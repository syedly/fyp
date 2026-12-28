const mongoose = require('mongoose');
const ChatThread = require('../models/ChatThread');
const AdminAgentProposal = require('../models/AdminAgentProposal');
const {
  scheduleAutomaticCompaction,
  compactThreadNow,
  getCompactionError,
} = require('../services/chatCompaction');
const { draftForChat } = require('../services/emailAttachments');
const { emailDraft } = require('../services/emailDrafts');
const { pinnedRefs } = require('../services/pinnedArtifacts');
const { subagentRefs } = require('./subAgentController');

const MAX_MESSAGES_PER_THREAD = 200;

function titleFor(message) {
  return message.replace(/\s+/g, ' ').trim().slice(0, 80) || 'New chat';
}

function messageFromBody(body) {
  const message = {
    role: body.role,
    text: body.text.trim(),
    attachmentNames: body.attachmentNames || [],
    sources: body.sources || [],
    warnings: body.warnings || [],
  };
  if (typeof body.thinking === 'string' && body.thinking.trim()) {
    message.thinking = body.thinking.trim();
  }
  if (body.thinkingStatus) message.thinkingStatus = body.thinkingStatus;
  if (body.provider) message.provider = body.provider;
  if (body.imageUrl) message.imageUrl = body.imageUrl;
  if (body.imageCaption) message.imageCaption = body.imageCaption.trim();
  if (body.artifacts?.length) {
    message.artifacts = body.artifacts.map(({ id, title, type, version, action }) => ({
      id, title, type, version, action,
    }));
  }
  if (body.quizCreated) {
    message.quizCreated = {
      id: body.quizCreated.id,
      title: body.quizCreated.title,
      questionCount: body.quizCreated.questionCount,
      mode: body.quizCreated.mode,
      path: body.quizCreated.path,
      ...(body.quizCreated.accessCode ? { accessCode: body.quizCreated.accessCode } : {}),
    };
  }
  return message;
}

function threadDto(thread) {
  if (!thread) return thread;
  const value = typeof thread.toObject === 'function' ? thread.toObject() : thread;
  return { ...value, contextUsage: value.lastContextUsage || null };
}

async function listThreads(req, res, next) {
  try {
    const threads = await ChatThread.find({ userId: req.user.sub })
      .select('title createdAt updatedAt summary summarizedUpTo lastContextUsage compacting compactionError')
      .sort({ updatedAt: -1 })
      .limit(50)
      .lean();
    res.json({ threads: threads.map(threadDto) });
  } catch (err) { next(err); }
}

async function createThread(req, res, next) {
  try {
    const text = req.body.message.trim();
    const pinned = await pinnedRefs(req.user.sub, req.body.pinnedArtifactIds);
    const thread = await ChatThread.create({
      userId: req.user.sub,
      title: titleFor(text),
      messages: [{
        role: 'user',
        text,
        attachmentNames: req.body.attachmentNames || [],
        ...(pinned.length ? { pinnedArtifacts: pinned } : {}),
      }],
      ...(pinned.length ? { pinnedArtifacts: pinned } : {}),
    });
    res.status(201).json({ thread: threadDto(thread) });
  } catch (err) { next(err); }
}

async function getThread(req, res, next) {
  try {
    const thread = await ChatThread.findOne({ _id: req.params.threadId, userId: req.user.sub }).lean();
    if (!thread) return res.status(404).json({ error: 'Chat thread not found' });
    res.json({ thread: threadDto(thread) });
  } catch (err) { next(err); }
}

async function appendMessage(req, res, next) {
  try {
    const thread = await ChatThread.findOne({ _id: req.params.threadId, userId: req.user.sub });
    if (!thread) return res.status(404).json({ error: 'Chat thread not found' });
    const wouldNeedAssistantReply = req.body.role === 'user';
    if (
      thread.messages.length >= MAX_MESSAGES_PER_THREAD
      || (wouldNeedAssistantReply && thread.messages.length >= MAX_MESSAGES_PER_THREAD - 1)
    ) {
      return res.status(409).json({ error: 'This chat reached its message limit. Start a new chat.' });
    }
    const message = messageFromBody(req.body);
    // A reply's email draft is stored unsent, with attachments the user may open; only the Send button
    // (emailController) sends it.
    const draft = req.body.role === 'assistant' ? emailDraft(req.body.emailDraft) : null;
    if (draft) message.emailDraft = await draftForChat(req.user.sub, draft);
    // Sub-agents this reply started, as they are now (a fast one may already have finished).
    if (req.body.role === 'assistant' && req.body.subagents?.length) {
      const refs = await subagentRefs(req.user.sub, req.body.subagents);
      if (refs.length) message.subagents = refs;
    }
    // Admin AI proposals this reply made: only the sender's own, so a card can never show someone else's.
    if (req.body.role === 'assistant' && Array.isArray(req.body.adminProposals) && req.body.adminProposals.length) {
      const ids = req.body.adminProposals.map(String).filter((id) => /^[a-f0-9]{24}$/i.test(id)).slice(0, 10);
      const own = await AdminAgentProposal.find({ _id: mongoose.trusted({ $in: ids }), adminId: req.user.sub }).select('_id').lean();
      if (own.length) message.adminProposals = own.map((p) => p._id);
    }
    // A user message records what it pinned; the thread keeps the current pins for the composer.
    if (req.body.role === 'user' && Array.isArray(req.body.pinnedArtifactIds)) {
      const pinned = await pinnedRefs(req.user.sub, req.body.pinnedArtifactIds);
      if (pinned.length) message.pinnedArtifacts = pinned;
      thread.pinnedArtifacts = pinned;
    }
    thread.messages.push(message);
    if (req.body.role === 'assistant' && req.body.contextUsage) {
      thread.lastContextUsage = req.body.contextUsage;
    }
    await thread.save();
    if (req.body.role === 'assistant') {
      try {
        await scheduleAutomaticCompaction(
          thread._id,
          req.user.sub,
          req.headers.authorization,
        );
      } catch (compactionError) {
        console.error('Could not schedule automatic chat compaction:', compactionError.message);
      }
    }
    const updatedThread = await ChatThread.findOne({ _id: thread._id, userId: req.user.sub }).lean();
    res.json({ thread: threadDto(updatedThread) });
  } catch (err) { next(err); }
}

async function compactThread(req, res, next) {
  try {
    const thread = await compactThreadNow(
      req.params.threadId,
      req.user.sub,
      req.headers.authorization,
    );
    if (!thread) return res.status(404).json({ error: 'Chat thread not found' });
    res.json({ thread: threadDto(thread) });
  } catch (err) {
    next(getCompactionError(err));
  }
}

// Renames one of the user's own chats. The list order (last activity) stays as it was.
async function renameThread(req, res, next) {
  try {
    const title = String(req.body.title).replace(/\s+/g, ' ').trim();
    const result = await ChatThread.updateOne(
      { _id: req.params.threadId, userId: req.user.sub },
      { $set: { title } },
      { timestamps: false, runValidators: true },
    );
    if (!result.matchedCount) return res.status(404).json({ error: 'Chat thread not found' });
    res.json({ _id: req.params.threadId, title });
  } catch (err) { next(err); }
}

// Chat history clean-up: a user deletes one of their own chats, or all of them. Saved Workspace items stay.
async function deleteThread(req, res, next) {
  try {
    const result = await ChatThread.deleteOne({ _id: req.params.threadId, userId: req.user.sub });
    if (!result.deletedCount) return res.status(404).json({ error: 'Chat thread not found' });
    res.json({ deleted: 1 });
  } catch (err) { next(err); }
}

async function deleteAllThreads(req, res, next) {
  try {
    const result = await ChatThread.deleteMany({ userId: req.user.sub });
    res.json({ deleted: result.deletedCount || 0 });
  } catch (err) { next(err); }
}

module.exports = { listThreads, createThread, getThread, appendMessage, compactThread, renameThread, deleteThread, deleteAllThreads };
