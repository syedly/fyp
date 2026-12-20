const { once } = require('events');
const test = require('node:test');
const assert = require('node:assert/strict');

// Set before the app loads (dotenv never overrides): a test token secret, local files, fake Cloudinary.
Object.assign(process.env, {
  JWT_SECRET: 'subagent-test-secret',
  MEDIA_STORAGE: 'local',
  CLOUDINARY_CLOUD_NAME: 'testcloud',
  CLOUDINARY_API_KEY: 'test-key',
  CLOUDINARY_API_SECRET: 'test-secret',
  OPENROUTER_ENCRYPTION_KEY: 'ab'.repeat(32),
});

const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const app = require('../src/app');
const ChatThread = require('../src/models/ChatThread');
const SubAgentRun = require('../src/models/SubAgentRun');
const { messageContextText } = require('../src/services/messageContext');
const { useFakeCollection } = require('./helpers/fakeArtifacts');

const userId = new mongoose.Types.ObjectId().toString();
const otherUserId = new mongoose.Types.ObjectId().toString();
const threadId = new mongoose.Types.ObjectId().toString();
const token = (sub) => jwt.sign({ sub, role: 'Student', type: 'access' }, process.env.JWT_SECRET);

let baseUrl;
let server;

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server?.close());

async function api(method, route, body, as = userId) {
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: { Authorization: `Bearer ${token(as)}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

// A Mongoose-like query result: awaitable, or read with .select()/.lean().
function query(value) {
  const result = {
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
    select: () => result,
    lean: async () => value,
  };
  return result;
}

function setup(t) {
  const runs = useFakeCollection(t, SubAgentRun);
  const chatWrites = [];
  t.mock.method(ChatThread, 'exists', async (filter) => (String(filter.userId) === userId ? { _id: threadId } : null));
  t.mock.method(ChatThread, 'updateOne', async (filter, update, options) => {
    chatWrites.push({ filter, update, options });
    return { acknowledged: true };
  });
  return { runs, chatWrites };
}

const NOTES = {
  title: 'Recursion notes', role: 'Note writer', instruction: 'Write one page of notes on recursion and save them.', threadId,
};

test('the AI engine records a sub-agent for the user\'s own chat', async (t) => {
  const { runs } = setup(t);

  const created = await api('POST', '/api/subagents', { ...NOTES, messageId: 'reply-1', pinnedArtifactIds: [] });

  assert.equal(created.status, 201);
  assert.equal(created.body.run.status, 'queued');
  assert.equal(created.body.run.messageId, 'reply-1');
  assert.equal(runs.length, 1);
  assert.equal((await api('POST', '/api/subagents', NOTES, otherUserId)).status, 404, "another user's chat is refused");
  assert.equal((await api('POST', '/api/subagents', { ...NOTES, title: '' })).status, 400);
});

test('only a few sub-agents can be active at once', async (t) => {
  setup(t);
  for (let n = 0; n < 6; n += 1) assert.equal((await api('POST', '/api/subagents', NOTES)).status, 201);

  const refused = await api('POST', '/api/subagents', NOTES);

  assert.equal(refused.status, 429);
  assert.equal(refused.body.code, 'SUBAGENT_LIMIT');
});

test('progress is appended, the result recorded, and the chat message gets the final status', async (t) => {
  const { chatWrites } = setup(t);
  const { run } = (await api('POST', '/api/subagents', NOTES)).body;
  const artifactId = new mongoose.Types.ObjectId().toString();
  const patch = (body) => api('PATCH', `/api/subagents/${run._id}`, body);

  const running = await patch({ status: 'running', steps: [{ kind: 'thought', text: 'Planning the notes' }] });
  assert.equal(running.body.run.status, 'running');
  await patch({ steps: [{ kind: 'tool', text: 'Saving to your Workspace…' }], artifactIds: [artifactId, artifactId] });
  const done = await patch({
    status: 'completed', resultSummary: '**Saved** Recursion notes (v1).', steps: [{ kind: 'output', text: 'Saved Recursion notes' }],
  });

  assert.equal(done.status, 200);
  assert.equal(done.body.run.status, 'completed');
  assert.deepEqual(done.body.run.steps.map(({ kind }) => kind), ['thought', 'tool', 'output']);
  assert.ok(done.body.run.steps.every(({ ts }) => ts));
  assert.deepEqual(done.body.run.artifactIds, [artifactId]);
  // Each status change reaches the chat message, so its pill and history line stay current.
  assert.deepEqual(chatWrites.map(({ update }) => update.$set['messages.$[message].subagents.$[run].status']), ['running', 'completed']);
  assert.deepEqual(chatWrites.at(-1), {
    filter: { _id: threadId, userId, 'messages.subagents.id': run._id },
    update: { $set: { 'messages.$[message].subagents.$[run].status': 'completed' } },
    options: { arrayFilters: [{ 'message.subagents.id': run._id }, { 'run.id': run._id }] },
  });

  const late = await patch({ steps: [{ kind: 'tool', text: 'too late' }] });
  assert.equal(late.status, 409);
  assert.equal(late.body.code, 'SUBAGENT_FINISHED');
});

test('runs keep only their latest steps, refuse backwards moves, and check what they record', async (t) => {
  setup(t);
  const { run } = (await api('POST', '/api/subagents', NOTES)).body;
  const patch = (body) => api('PATCH', `/api/subagents/${run._id}`, body);
  await patch({ status: 'running' });
  for (let batch = 0; batch < 4; batch += 1) {
    await patch({ steps: Array.from({ length: 20 }, (_, n) => ({ kind: 'thought', text: `step ${batch * 20 + n}` })) });
  }

  const { body } = await api('GET', `/api/subagents/${run._id}`);
  assert.equal(body.run.steps.length, 60);
  assert.equal(body.run.steps[0].text, 'step 20');
  assert.equal((await patch({ status: 'queued' })).body.code, 'SUBAGENT_STATUS');
  assert.equal((await patch({ steps: [{ kind: 'shout', text: 'x' }] })).status, 400);
  assert.equal((await api('GET', `/api/subagents/${run._id}`, undefined, otherUserId)).status, 404);
});

test('a run left active by a stopped AI engine is marked failed when next read', async (t) => {
  const { runs, chatWrites } = setup(t);
  const { run } = (await api('POST', '/api/subagents', NOTES)).body;
  await api('PATCH', `/api/subagents/${run._id}`, { status: 'running' });
  runs[0].updatedAt = new Date(Date.now() - 11 * 60 * 1000).toISOString();

  const read = await api('GET', `/api/subagents/${run._id}`);

  assert.equal(read.body.run.status, 'failed');
  assert.match(read.body.run.error, /stopped unexpectedly/);
  assert.equal(chatWrites.at(-1).update.$set['messages.$[message].subagents.$[run].status'], 'failed');
  const fresh = (await api('POST', '/api/subagents', NOTES)).body.run;
  assert.equal((await api('GET', `/api/subagents/${fresh._id}`)).body.run.status, 'queued', 'a recent run is left alone');
});

test("a chat lists its sub-agents, and replies keep their current status", async (t) => {
  setup(t);
  const first = (await api('POST', '/api/subagents', NOTES)).body.run;
  const second = (await api('POST', '/api/subagents', { ...NOTES, title: 'Recursion quiz', role: 'Quiz maker' })).body.run;
  await api('PATCH', `/api/subagents/${first._id}`, { status: 'completed', resultSummary: 'Done' });

  const listed = await api('GET', `/api/chat-threads/${threadId}/subagents`);
  assert.deepEqual(listed.body.runs.map(({ title, status }) => `${title}:${status}`), ['Recursion notes:completed', 'Recursion quiz:queued']);
  assert.equal(listed.body.runs[0].steps, undefined);

  const thread = { _id: threadId, userId, messages: [{ role: 'user', text: 'Notes and a quiz please' }], save: async () => {} };
  t.mock.method(ChatThread, 'findOne', () => query(thread));
  const saved = await api('POST', `/api/ai/threads/${threadId}/messages`, {
    role: 'assistant',
    text: 'Two sub-agents are on it.',
    subagents: [
      { id: first._id, title: 'Recursion notes', role: 'Note writer', status: 'running' },
      { id: second._id, title: 'Recursion quiz', role: 'Quiz maker', status: 'queued' },
      { id: new mongoose.Types.ObjectId().toString(), title: 'Not mine', role: 'x', status: 'queued' },
    ],
  });

  assert.equal(saved.status, 200);
  assert.deepEqual(thread.messages.at(-1).subagents, [
    { id: first._id, title: 'Recursion notes', role: 'Note writer', status: 'completed' },
    { id: second._id, title: 'Recursion quiz', role: 'Quiz maker', status: 'queued' },
  ]);
  assert.equal(
    messageContextText(thread.messages.at(-1)),
    'Two sub-agents are on it.\n[Sub-Agent: Recursion notes (completed)]\n[Sub-Agent: Recursion quiz (queued)]',
  );
});
