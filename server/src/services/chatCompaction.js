const axios = require('axios');
const mongoose = require('mongoose');
const ChatThread = require('../models/ChatThread');
const { loadUserAISettings } = require('./userAIProfile');
const { AI_ENGINE_URL, toAiError } = require('./aiEngineClient');
const { messageContextText } = require('./messageContext');

const RECENT_WINDOW = 10;
const COMPACT_MESSAGE_THRESHOLD = 16;
const MAX_CONTEXT_TOKENS = 400000;
const AUTO_COMPACT_TOKEN_THRESHOLD = MAX_CONTEXT_TOKENS * 0.75;
const COMPACTION_BATCH_SIZE = 20;

function eligibleMessages(thread) {
  const eligibleEnd = Math.max(0, thread.messages.length - RECENT_WINDOW);
  const cursor = Number.isInteger(thread.summarizedUpTo) ? thread.summarizedUpTo : -1;
  const start = Math.max(0, cursor + 1);
  const end = Math.min(eligibleEnd, start + COMPACTION_BATCH_SIZE);
  return {
    end,
    messages: thread.messages.slice(Math.max(0, cursor + 1), end)
      .map((message) => ({ role: message.role, text: messageContextText(message) })),
  };
}

function shouldAutoCompact(thread) {
  const { messages } = eligibleMessages(thread);
  const usedTokens = Number(thread.lastContextUsage?.usedTokens || 0);
  return messages.length >= COMPACT_MESSAGE_THRESHOLD || usedTokens >= AUTO_COMPACT_TOKEN_THRESHOLD;
}

function compactionErrorMessage(error) {
  if (error?.response?.status === 400 || error?.response?.status === 503) {
    return 'Compaction needs an available Gemini API key. Add one in AI settings, then try again.';
  }
  return 'Compaction could not finish. Please try again.';
}

async function runCompaction(threadId, userId, accessToken, { manual = false } = {}) {
  const thread = await ChatThread.findOne({ _id: threadId, userId });
  if (!thread) {
    const error = new Error('Chat thread not found');
    error.status = 404;
    throw error;
  }
  if (thread.compacting) {
    if (manual) {
      const error = new Error('This chat is already being compacted.');
      error.status = 409;
      throw error;
    }
    return thread;
  }

  const { end, messages } = eligibleMessages(thread);
  if (!messages.length) {
    if (thread.lastContextUsage) {
      thread.lastContextUsage.compacting = false;
      thread.lastContextUsage.summarizedUpTo = thread.summarizedUpTo;
      await thread.save();
    }
    return thread;
  }
  if (!manual && !shouldAutoCompact(thread)) return thread;

  const locked = await ChatThread.findOneAndUpdate(
    { _id: threadId, userId, compacting: mongoose.trusted({ $ne: true }) },
    { $set: {
      compacting: true,
      compactionError: '',
      'lastContextUsage.compacting': true,
    } },
    { new: true },
  );
  if (!locked) return ChatThread.findOne({ _id: threadId, userId });

  const compact = async () => {
    try {
      const aiSettings = await loadUserAISettings(userId);
      if (!aiSettings.geminiApiKey) {
        const error = new Error('Gemini API key is required for conversation compaction.');
        error.status = 400;
        throw error;
      }
      const response = await axios.post(`${AI_ENGINE_URL}/chat/compact`, {
        summary: locked.summary || '',
        messages,
        summarizedUpTo: end - 1,
      }, {
        headers: {
          Authorization: accessToken,
          'X-AI-Gemini-API-Key': aiSettings.geminiApiKey,
        },
        timeout: Number(process.env.AI_ENGINE_TIMEOUT_MS) || 300000,
      });
      const result = response.data;
      const updated = await ChatThread.findOne({ _id: threadId, userId });
      if (!updated) return;
      updated.summary = result.summary;
      updated.summarizedUpTo = end - 1;
      updated.compacting = false;
      updated.compactionError = '';
      const previousUsage = updated.lastContextUsage?.toObject?.() || updated.lastContextUsage || {};
      const summaryTokens = Number(result.summaryTokens || 0);
      const usedTokens = Number(previousUsage.systemAndMemoryTokens || 0)
        + Number(previousUsage.recentMessagesTokens || 0)
        + summaryTokens;
      updated.lastContextUsage = {
        ...previousUsage,
        usedTokens,
        maxTokens: MAX_CONTEXT_TOKENS,
        percentage: Math.round(usedTokens * 10000 / MAX_CONTEXT_TOKENS) / 100,
        compacted: true,
        compacting: false,
        summaryTokens,
        summarizedUpTo: end - 1,
      };
      await updated.save();
    } catch (error) {
      const message = compactionErrorMessage(error);
      await ChatThread.updateOne(
        { _id: threadId, userId },
        { $set: {
          compacting: false,
          compactionError: message,
          'lastContextUsage.compacting': false,
        } },
      );
      console.error('Automatic chat compaction failed:', error.message);
      if (manual) throw Object.assign(new Error(message), { status: 502 });
    }
  };

  if (manual) {
    await compact();
    return ChatThread.findOne({ _id: threadId, userId });
  }
  void compact().catch((error) => {
    console.error('Could not record automatic chat compaction failure:', error.message);
  });
  return locked;
}

async function scheduleAutomaticCompaction(threadId, userId, accessToken) {
  return runCompaction(threadId, userId, accessToken);
}

async function compactThreadNow(threadId, userId, accessToken) {
  let thread;
  do {
    thread = await runCompaction(threadId, userId, accessToken, { manual: true });
    if (thread.compactionError) {
      const error = new Error(thread.compactionError);
      error.status = 502;
      throw error;
    }
  } while (eligibleMessages(thread).messages.length > 0);
  return ChatThread.findOne({ _id: threadId, userId }).lean();
}

function getCompactionError(error) {
  return toAiError(error);
}

module.exports = {
  RECENT_WINDOW,
  MAX_CONTEXT_TOKENS,
  scheduleAutomaticCompaction,
  compactThreadNow,
  getCompactionError,
};
