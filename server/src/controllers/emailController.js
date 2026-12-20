const axios = require('axios');
const mongoose = require('mongoose');
const ChatThread = require('../models/ChatThread');
const { AI_ENGINE_URL } = require('../services/aiEngineClient');
const {
  MAX_ATTACHMENT_BYTES, attachmentRef, resolveAttachments,
} = require('../services/emailAttachments');
const { emailDraft } = require('../services/emailDrafts');

// A send that never finished (for example, the server stopped mid-request) can be tried again after this.
const STALE_SEND_MS = 5 * 60 * 1000;
const SEND_TIMEOUT_MS = 60000;

function failureFrom(error) {
  const detail = error.response?.data?.detail;
  if (detail && typeof detail === 'object' && detail.error) {
    const status = [400, 409, 429, 503].includes(error.response.status) ? error.response.status : 502;
    return { status, message: String(detail.error), code: detail.code || 'EMAIL_SEND_FAILED' };
  }
  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
    // Gmail may still have sent it, so a blind retry could send it twice.
    return {
      status: 504,
      message: 'Sending took too long, so it may or may not have been sent. Check your Gmail Sent folder before trying again.',
      code: 'EMAIL_SEND_UNCONFIRMED',
    };
  }
  if (['ECONNREFUSED', 'ENOTFOUND', 'ECONNRESET', 'EAI_AGAIN'].includes(error.code)) {
    return { status: 503, message: 'The AI service is not running, so the email was not sent.', code: 'AI_ENGINE_DOWN' };
  }
  return { status: 502, message: 'The email could not be sent. Please try again.', code: 'EMAIL_SEND_FAILED' };
}

// POST /api/ai/threads/:threadId/messages/:messageIndex/email — the user clicked Send on a chat draft
// (possibly after editing it). The draft is claimed first, so two clicks or two tabs send it once.
async function sendEmailDraft(req, res, next) {
  try {
    const userId = req.user.sub;
    const { threadId } = req.params;
    const index = Number(req.params.messageIndex);
    const { attachmentIds, ...message } = emailDraft(req.body);
    // Attachments are checked again now: one may have been deleted or unshared since it was drafted.
    const attachments = await resolveAttachments(userId, attachmentIds);
    if (attachments.length !== attachmentIds.length) {
      return res.status(404).json({
        error: 'An attachment is no longer in your Workspace. Remove it from the draft and try again.',
        code: 'EMAIL_ATTACHMENT_UNAVAILABLE',
      });
    }
    if (attachments.reduce((total, file) => total + file.size, 0) > MAX_ATTACHMENT_BYTES) {
      return res.status(413).json({ error: 'Attachments must total 20 MB or less.', code: 'EMAIL_ATTACHMENTS_TOO_LARGE' });
    }
    const draft = { ...message, attachments: attachments.map(attachmentRef) };
    const path = `messages.${index}.emailDraft`;
    const attemptedAt = new Date();

    const claimed = await ChatThread.findOneAndUpdate(
      {
        _id: threadId,
        userId,
        [`messages.${index}.role`]: 'assistant',
        $or: [
          { [`${path}.status`]: mongoose.trusted({ $in: ['draft', 'failed'] }) },
          {
            [`${path}.status`]: 'sending',
            [`${path}.attemptedAt`]: mongoose.trusted({ $lt: new Date(attemptedAt.getTime() - STALE_SEND_MS) }),
          },
        ],
      },
      { $set: { [path]: { ...draft, status: 'sending', attemptedAt } } },
      { new: true, projection: { _id: 1 } },
    ).lean();
    if (!claimed) {
      const thread = await ChatThread.findOne({ _id: threadId, userId })
        .select({ messages: { $slice: [index, 1] } })
        .lean();
      const current = thread?.messages?.[0]?.emailDraft;
      if (current?.status === 'sent') {
        return res.status(409).json({ error: 'This email was already sent.', code: 'EMAIL_ALREADY_SENT', emailDraft: current });
      }
      if (current?.status === 'sending') {
        return res.status(409).json({ error: 'This email is already being sent.', code: 'EMAIL_SENDING' });
      }
      return res.status(404).json({ error: 'That email draft was not found.', code: 'EMAIL_DRAFT_NOT_FOUND' });
    }

    let response;
    try {
      response = await axios.post(`${AI_ENGINE_URL}/integrations/gmail/send`, {
        ...message,
        attachments: attachments.map(({ filename, mimeType, fileUrl }) => ({ name: filename, mimeType, url: fileUrl })),
      }, {
        headers: { Authorization: req.headers.authorization },
        timeout: SEND_TIMEOUT_MS,
      });
    } catch (error) {
      const failure = failureFrom(error);
      const failed = { ...draft, status: 'failed', attemptedAt, error: failure.message.slice(0, 300) };
      await ChatThread.updateOne({ _id: threadId, userId }, { $set: { [path]: failed } });
      return res.status(failure.status).json({ error: failure.message, code: failure.code, emailDraft: failed });
    }
    const sent = { ...draft, status: 'sent', attemptedAt, sentAt: new Date() };
    try {
      await ChatThread.updateOne({ _id: threadId, userId }, { $set: { [path]: sent } });
    } catch (error) {
      // The email went out: failing to note that must not tell the user it failed.
      console.error('An email was sent but its chat draft could not be marked as sent:', error.message);
    }
    return res.json({ emailDraft: sent, messageId: response.data?.messageId || null });
  } catch (error) {
    next(error);
  }
}

module.exports = { sendEmailDraft };
