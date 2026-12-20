const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const ChatThread = require('../src/models/ChatThread');
const Schedule = require('../src/models/Schedule');
const ScheduleRun = require('../src/models/ScheduleRun');
const User = require('../src/models/User');
const aiEngineClient = require('../src/services/aiEngineClient');
const chatCompaction = require('../src/services/chatCompaction');
const userAIProfile = require('../src/services/userAIProfile');
const {
  calculateNextRunAt,
  executeSchedule,
  readAIStream,
  stopScheduleRunner,
} = require('../src/services/scheduleRunner');

test('computes timezone-aware next occurrences and validates cron/timezone', () => {
  const next = calculateNextRunAt('0 21 * * *', 'Asia/Karachi', new Date('2026-12-20T08:00:00Z'));
  assert.equal(next.toISOString(), '2026-12-20T16:00:00.000Z');
  assert.equal(calculateNextRunAt('not-cron', 'Asia/Karachi'), null);
});

test('reads streaming AI text and context events from SSE', async () => {
  async function* chunks() {
    yield Buffer.from('data: {"text":"Study output"}\n\n');
    yield Buffer.from('data: {"contextUsage":{"usedTokens":120}}\n\n');
    yield Buffer.from('data: {"imageUrl":"/uploads/generated/unique.png","imageCaption":"A study diagram."}\n\n');
    yield Buffer.from('data: [DONE]\n\n');
  }
  const result = await readAIStream(chunks());
  assert.equal(result.answer, 'Study output');
  assert.equal(result.contextUsage.usedTokens, 120);
  assert.equal(result.imageUrl, '/uploads/generated/unique.png');
  assert.equal(result.imageCaption, 'A study diagram.');
  assert.deepEqual(result.artifacts, []);
});

test('keeps one valid Workspace reference per item from a schedule’s SSE stream', async () => {
  const id = new mongoose.Types.ObjectId().toString();
  const artifact = (fields) => `data: ${JSON.stringify({ artifact: { id, title: 'Python quiz', type: 'quiz', ...fields } })}\n\n`;
  async function* chunks() {
    yield Buffer.from(artifact({ version: 1, action: 'created' }));
    yield Buffer.from('data: {"text":"Saved your quiz, then added a hard question."}\n\n');
    yield Buffer.from(artifact({ version: 2, action: 'updated', content: 'Full quiz text' }));
    yield Buffer.from('data: {"artifact":{"id":"not-an-id","title":"Broken","type":"quiz","version":1}}\n\n');
    yield Buffer.from(`data: ${JSON.stringify({ artifact: { id, title: 'Python quiz', type: 'essay', version: 3 } })}\n\n`);
    yield Buffer.from('data: [DONE]\n\n');
  }
  const result = await readAIStream(chunks());
  assert.deepEqual(result.artifacts, [{ id, title: 'Python quiz', type: 'quiz', version: 2, action: 'updated' }]);
});

test('repeated runs append both outputs to the schedule’s existing thread', async (t) => {
  t.after(() => stopScheduleRunner());
  const scheduleId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const threadId = new mongoose.Types.ObjectId();
  const schedule = {
    _id: scheduleId,
    userId,
    title: 'Daily Python review',
    prompt: 'Review Python loops.',
    cronExpression: '0 21 * * *',
    timezone: 'Asia/Karachi',
    status: 'active',
    threadId,
    nextRunAt: null,
    save: async () => {},
  };
  const thread = {
    _id: threadId,
    userId,
    summary: '',
    summarizedUpTo: -1,
    messages: [],
    save: async () => {},
  };
  const runRows = [];
  let answerCount = 0;
  const requestPayloads = [];
  let createThreadCount = 0;
  let lockCount = 0;

  t.mock.method(Schedule, 'findOneAndUpdate', () => ({
    select: async () => {
      lockCount += 1;
      schedule.lockToken = `lock-${lockCount}`;
      return schedule;
    },
  }));
  t.mock.method(Schedule, 'findOne', async () => schedule);
  t.mock.method(Schedule, 'findById', async () => schedule);
  t.mock.method(Schedule, 'updateOne', async () => ({ modifiedCount: 1 }));
  t.mock.method(ChatThread, 'findOne', async () => thread);
  t.mock.method(ChatThread, 'create', async () => {
    createThreadCount += 1;
    return thread;
  });
  t.mock.method(ScheduleRun, 'create', async (fields) => {
    const row = { _id: new mongoose.Types.ObjectId(), ...fields };
    runRows.push(row);
    return row;
  });
  t.mock.method(ScheduleRun, 'updateOne', async () => ({ modifiedCount: 1 }));
  t.mock.method(User, 'findById', () => ({
    select: async () => ({ _id: userId, role: 'Student' }),
  }));
  t.mock.method(jwt, 'sign', () => 'test-access-token');
  t.mock.method(userAIProfile, 'loadUserAISettings', async () => ({
    provider: 'gemini',
    apiKey: 'test-key',
    geminiApiKey: 'test-key',
    model: 'gemini-test',
    effort: 'low',
    baseUrl: '',
  }));
  t.mock.method(chatCompaction, 'scheduleAutomaticCompaction', async () => {});
  t.mock.method(aiEngineClient, 'aiHeaders', () => ({ Authorization: 'Bearer test-token' }));
  t.mock.method(axios, 'post', async (_url, payload) => {
    requestPayloads.push(payload);
    answerCount += 1;
    async function* responseStream() {
      yield Buffer.from(`data: {"text":"Scheduled answer ${answerCount}"}\n\n`);
      yield Buffer.from('data: [DONE]\n\n');
    }
    return { data: responseStream() };
  });

  const first = await executeSchedule(scheduleId, { userId, manual: true });
  const second = await executeSchedule(scheduleId, { userId, manual: true });

  assert.equal(first.status, 'success');
  assert.equal(second.status, 'success');
  assert.equal(String(first.threadId), String(threadId));
  assert.equal(String(second.threadId), String(threadId));
  assert.equal(createThreadCount, 0);
  assert.deepEqual(requestPayloads[0].history, []);
  assert.deepEqual(requestPayloads[1].history.map((message) => message.role), ['user', 'assistant']);
  assert.match(
    requestPayloads[1].history[0].text,
    /^Scheduled run: Daily Python review\n\nScheduled for .+\.\n\nReview Python loops\.$/,
  );
  assert.equal(requestPayloads[1].history[1].text, 'Scheduled answer 1');
  assert.deepEqual(runRows.map((run) => String(run.threadId)), [String(threadId), String(threadId)]);
  assert.deepEqual(
    thread.messages.filter((message) => message.role === 'assistant').map((message) => message.text),
    ['Scheduled answer 1', 'Scheduled answer 2'],
  );
});
