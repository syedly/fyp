const ChatThread = require('../models/ChatThread');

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

async function listThreads(req, res, next) {
  try {
    const threads = await ChatThread.find({ userId: req.user.sub })
      .select('title createdAt updatedAt')
      .sort({ updatedAt: -1 })
      .limit(50)
      .lean();
    res.json({ threads });
  } catch (err) { next(err); }
}

async function createThread(req, res, next) {
  try {
    const text = req.body.message.trim();
    const thread = await ChatThread.create({
      userId: req.user.sub,
      title: titleFor(text),
      messages: [{
        role: 'user',
        text,
        attachmentNames: req.body.attachmentNames || [],
      }],
    });
    res.status(201).json({ thread });
  } catch (err) { next(err); }
}

async function getThread(req, res, next) {
  try {
    const thread = await ChatThread.findOne({ _id: req.params.threadId, userId: req.user.sub }).lean();
    if (!thread) return res.status(404).json({ error: 'Chat thread not found' });
    res.json({ thread });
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
    thread.messages.push(messageFromBody(req.body));
    await thread.save();
    res.json({ thread });
  } catch (err) { next(err); }
}

module.exports = { listThreads, createThread, getThread, appendMessage };
