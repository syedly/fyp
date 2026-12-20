const { once } = require('events');
const test = require('node:test');
const assert = require('node:assert/strict');

// Set before the app loads (dotenv never overrides): a test token secret, local files, fake Cloudinary.
Object.assign(process.env, {
  JWT_SECRET: 'sharing-test-secret',
  MEDIA_STORAGE: 'local',
  CLOUDINARY_CLOUD_NAME: 'testcloud',
  CLOUDINARY_API_KEY: 'test-key',
  CLOUDINARY_API_SECRET: 'test-secret',
  OPENROUTER_ENCRYPTION_KEY: 'ab'.repeat(32),
});

const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const app = require('../src/app');
const Artifact = require('../src/models/Artifact');
const ChatThread = require('../src/models/ChatThread');
const User = require('../src/models/User');
const { useFakeArtifacts } = require('./helpers/fakeArtifacts');

const people = {
  owner: { _id: new mongoose.Types.ObjectId().toString(), name: 'Sara Owner', email: 'sara@example.com' },
  friend: { _id: new mongoose.Types.ObjectId().toString(), name: 'Ali Friend', email: 'ali@example.com' },
  stranger: { _id: new mongoose.Types.ObjectId().toString(), name: 'Zed Stranger', email: 'zed@example.com' },
};
const tokens = Object.fromEntries(Object.entries(people).map(([role, person]) => [
  role, jwt.sign({ sub: person._id, role: 'Student', type: 'access' }, process.env.JWT_SECRET),
]));

let baseUrl;
let server;

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server?.close());

function as(role) {
  return async (method, route, body) => {
    const response = await fetch(`${baseUrl}${route}`, {
      method,
      headers: { Authorization: `Bearer ${tokens[role]}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
}
const owner = as('owner');
const friend = as('friend');
const stranger = as('stranger');

// A Mongoose-like query result: awaitable, or read with .select()/.lean().
function query(value) {
  const result = {
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
    select: () => result,
    lean: async () => value,
  };
  return result;
}

// The users collection: lookups by email (sharing) and by id (owner names on shared items).
function fakeUsers(t) {
  const all = Object.values(people);
  t.mock.method(User, 'findOne', (filter) => query(all.find((person) => person.email === filter.email) || null));
  t.mock.method(User, 'find', (filter) => {
    const ids = (filter._id.$in || [filter._id]).map(String);
    return query(all.filter((person) => ids.includes(person._id)));
  });
}

async function sharedQuiz(t) {
  const rows = useFakeArtifacts(t);
  fakeUsers(t);
  const created = await owner('POST', '/api/artifacts', {
    type: 'quiz', title: 'Python quiz', content: '1. What does len([1, 2]) return?',
  });
  return { rows, id: created.body.artifact._id };
}

test('the owner shares an item by email; the recipient can view it but not change it', async (t) => {
  const { rows, id } = await sharedQuiz(t);

  const shared = await owner('POST', `/api/artifacts/${id}/share`, { email: ' Ali@Example.com ' });
  assert.equal(shared.status, 201);
  assert.deepEqual(shared.body.share, { userId: people.friend._id, email: 'ali@example.com', name: 'Ali Friend', permission: 'view' });
  assert.equal(shared.body.artifact.version, 1, 'sharing does not change the content version');

  const mine = await friend('GET', '/api/artifacts?scope=shared');
  assert.deepEqual(mine.body.artifacts.map(({ title, access, owner: from }) => ({ title, access, from })), [
    { title: 'Python quiz', access: 'view', from: { name: 'Sara Owner', email: 'sara@example.com' } },
  ]);
  assert.equal(mine.body.artifacts[0].sharedWith, undefined, 'recipients do not see who else it is shared with');
  assert.deepEqual((await friend('GET', '/api/artifacts')).body.artifacts, [], 'their own list stays their own');

  const opened = await friend('GET', `/api/artifacts/${id}`);
  assert.equal(opened.status, 200);
  assert.equal(opened.body.artifact.content, '1. What does len([1, 2]) return?');

  const edit = await friend('PATCH', `/api/artifacts/${id}`, { appendContent: '2. New question?' });
  assert.equal(edit.status, 403);
  assert.equal(edit.body.code, 'ARTIFACT_VIEW_ONLY');
  assert.equal((await friend('DELETE', `/api/artifacts/${id}`)).body.code, 'ARTIFACT_OWNER_ONLY');
  assert.equal((await friend('POST', `/api/artifacts/${id}/share`, { email: 'zed@example.com' })).body.code, 'ARTIFACT_OWNER_ONLY');
  assert.equal((await stranger('GET', `/api/artifacts/${id}`)).status, 404, 'nobody else can open it');
  assert.equal(rows.length, 1);
});

test('with edit permission a recipient updates the item in place (v1 to v2)', async (t) => {
  const { rows, id } = await sharedQuiz(t);
  await owner('POST', `/api/artifacts/${id}/share`, { email: 'ali@example.com' });

  const upgraded = await owner('POST', `/api/artifacts/${id}/share`, { email: 'ali@example.com', permission: 'edit' });
  assert.equal(upgraded.status, 200);
  assert.deepEqual(upgraded.body.artifact.sharedWith.map(({ email, permission }) => ({ email, permission })), [
    { email: 'ali@example.com', permission: 'edit' },
  ], 'sharing again changes the permission instead of adding a duplicate');

  const edited = await friend('PATCH', `/api/artifacts/${id}`, { appendContent: '2. What is a tuple?', expectedVersion: 1 });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.artifact.version, 2);
  assert.equal(edited.body.artifact.access, 'edit');
  assert.equal(rows.length, 1, 'no copy was created');
  assert.match(rows[0].content, /What is a tuple\?$/);
  assert.equal((await owner('GET', `/api/artifacts/${id}`)).body.artifact.version, 2, 'the owner sees the same item at v2');
});

test('only registered users can receive items, and an owner cannot share with themselves', async (t) => {
  const { id } = await sharedQuiz(t);

  const unknown = await owner('POST', `/api/artifacts/${id}/share`, { email: 'nobody@example.com' });
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.code, 'SHARE_USER_NOT_FOUND');
  assert.match(unknown.body.error, /nobody@example\.com/);
  assert.equal((await owner('POST', `/api/artifacts/${id}/share`, { email: 'sara@example.com' })).body.code, 'SHARE_WITH_SELF');
  assert.equal((await owner('POST', `/api/artifacts/${id}/share`, { email: 'not-an-email' })).status, 400);
  assert.equal((await owner('POST', `/api/artifacts/${id}/share`, { email: 'ali@example.com', permission: 'admin' })).status, 400);
});

test('the owner can stop sharing, and a recipient can remove an item from their own list', async (t) => {
  const { id } = await sharedQuiz(t);
  await owner('POST', `/api/artifacts/${id}/share`, { email: 'ali@example.com' });
  await owner('POST', `/api/artifacts/${id}/share`, { email: 'zed@example.com', permission: 'edit' });

  assert.equal((await friend('DELETE', `/api/artifacts/${id}/share/${people.stranger._id}`)).status, 403);
  const revoked = await owner('DELETE', `/api/artifacts/${id}/share/${people.friend._id}`);
  assert.equal(revoked.status, 200);
  assert.equal(revoked.body.removed, true);
  assert.deepEqual(revoked.body.artifact.sharedWith.map(({ email }) => email), ['zed@example.com']);
  assert.equal((await friend('GET', `/api/artifacts/${id}`)).status, 404);

  const left = await stranger('DELETE', `/api/artifacts/${id}/share/${people.stranger._id}`);
  assert.equal(left.status, 200);
  assert.equal(left.body.artifact, null);
  assert.deepEqual((await stranger('GET', '/api/artifacts?scope=shared')).body.artifacts, []);
});

test('"all" lists own and shared items together, for "@" suggestions and pins', async (t) => {
  const { id } = await sharedQuiz(t);
  await owner('POST', `/api/artifacts/${id}/share`, { email: 'ali@example.com' });
  await friend('POST', '/api/artifacts', { type: 'note', title: 'Python notes', content: 'Lists and tuples' });

  const suggestions = await friend('GET', '/api/artifacts?scope=all&q=python');
  assert.deepEqual(suggestions.body.artifacts.map(({ title, access }) => `${title}:${access}`).sort(), [
    'Python notes:owner', 'Python quiz:view',
  ]);
  assert.equal((await friend('GET', '/api/artifacts?scope=everyone')).status, 400);

  let created;
  t.mock.method(ChatThread, 'create', async (doc) => {
    created = doc;
    return { toObject: () => ({ _id: new mongoose.Types.ObjectId().toString(), ...doc }) };
  });
  const started = await friend('POST', '/api/ai/threads', { message: 'Quiz me on this', pinnedArtifactIds: [id] });
  assert.equal(started.status, 201);
  assert.deepEqual(created.pinnedArtifacts, [{ id, title: 'Python quiz', type: 'quiz', version: 1 }]);
});
