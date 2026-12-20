const test = require('node:test');
const assert = require('node:assert/strict');

// A throwaway key so the test can store and read an encrypted Gemini key.
process.env.OPENROUTER_ENCRYPTION_KEY = 'ab'.repeat(32);

const axios = require('axios');
const mongoose = require('mongoose');
const AIProfile = require('../src/models/AIProfile');
const ChatThread = require('../src/models/ChatThread');
const { compactThreadNow } = require('../src/services/chatCompaction');
const { MAX_CONTEXT_MESSAGE_CHARS, messageContextText } = require('../src/services/messageContext');
const { encryptSecret } = require('../src/services/secretEncryption');

const IMAGE_URL = '/uploads/generated/0b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.png';
const QUIZ_BODY = 'Q1. What does a list comprehension return? '.repeat(200);

function query(value) {
  return {
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
    lean: async () => value,
  };
}

test('compaction sends Workspace items and images to the summarizer as short text references', async (t) => {
  const thread = {
    _id: new mongoose.Types.ObjectId(),
    userId: new mongoose.Types.ObjectId(),
    summary: '',
    summarizedUpTo: -1,
    compacting: false,
    messages: Array.from({ length: 26 }, (_, index) => ({
      role: index % 2 ? 'assistant' : 'user',
      text: `Message ${index + 1}`,
    })),
    save: async () => {},
  };
  // Even when a message carries a whole artifact, only its reference may reach the model.
  thread.messages[1] = {
    role: 'assistant',
    text: 'I added two hard questions to your quiz.',
    artifacts: [{
      id: new mongoose.Types.ObjectId().toString(),
      title: 'Python quiz',
      type: 'quiz',
      version: 2,
      action: 'updated',
      content: QUIZ_BODY,
      fileUrl: '/uploads/workspace/0b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.pdf',
    }],
  };
  thread.messages[3] = {
    role: 'assistant',
    text: 'Here is the diagram.',
    imageUrl: IMAGE_URL,
    imageCaption: 'The water cycle',
  };
  thread.messages[4] = {
    role: 'user',
    text: 'Summarize my pinned notes.',
    pinnedArtifacts: [{ id: new mongoose.Types.ObjectId().toString(), title: 'Recursion notes', type: 'note', version: 3 }],
  };
  const requests = [];
  t.mock.method(ChatThread, 'findOne', () => query(thread));
  t.mock.method(ChatThread, 'findOneAndUpdate', async () => thread);
  t.mock.method(AIProfile, 'findOne', () => ({
    select: async () => ({ provider: 'gemini', providerKeys: { gemini: encryptSecret('test-gemini-key') } }),
  }));
  t.mock.method(axios, 'post', async (url, body) => {
    requests.push({ url, body });
    return { data: { summary: 'Earlier: quiz edits and a water cycle diagram.', summaryTokens: 12 } };
  });

  await compactThreadNow(thread._id, thread.userId, 'Bearer test-token');

  assert.equal(requests.length, 1);
  assert.match(requests[0].url, /\/chat\/compact$/);
  const { messages } = requests[0].body;
  assert.equal(messages.length, 16, 'the 10 most recent messages stay out of the summary');
  for (const message of messages) {
    assert.deepEqual(Object.keys(message).sort(), ['role', 'text']);
    assert.equal(typeof message.text, 'string');
  }
  assert.equal(messages[1].text, 'I added two hard questions to your quiz.\n[Artifact: Python quiz (v2, quiz)]');
  assert.equal(messages[3].text, `Here is the diagram.\n[Image: The water cycle at ${IMAGE_URL}]`);
  assert.equal(messages[4].text, 'Summarize my pinned notes.\n[Pinned: Recursion notes (v3, note)]');
  const payload = JSON.stringify(requests[0].body);
  assert.equal(payload.includes('list comprehension'), false, 'artifact content must not be summarized');
  assert.equal(payload.includes('/uploads/workspace/'), false, 'uploaded files are not referenced by path');
  assert.equal(thread.summary, 'Earlier: quiz edits and a water cycle diagram.');
  assert.equal(thread.summarizedUpTo, 15);
});

test('references fit within the AI engine’s per-message limit, even for a full-length message', () => {
  const text = messageContextText({
    text: 'x'.repeat(MAX_CONTEXT_MESSAGE_CHARS),
    imageUrl: IMAGE_URL,
    imageCaption: 'A diagram',
    artifacts: [{ title: 'Python quiz', type: 'quiz', version: 3 }],
  });
  assert.equal(text.length, MAX_CONTEXT_MESSAGE_CHARS);
  assert.ok(text.endsWith(`…\n[Image: A diagram at ${IMAGE_URL}]\n[Artifact: Python quiz (v3, quiz)]`));
  assert.equal(messageContextText({ text: 'Plain answer' }), 'Plain answer');
});
