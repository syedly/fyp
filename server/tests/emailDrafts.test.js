const { once } = require('events');
const test = require('node:test');
const assert = require('node:assert/strict');

// Set before the app loads (dotenv never overrides): a test token secret, local files, fake Cloudinary.
Object.assign(process.env, {
  JWT_SECRET: 'email-test-secret',
  MEDIA_STORAGE: 'local',
  CLOUDINARY_CLOUD_NAME: 'testcloud',
  CLOUDINARY_API_KEY: 'test-key',
  CLOUDINARY_API_SECRET: 'test-secret',
  OPENROUTER_ENCRYPTION_KEY: 'ab'.repeat(32),
});

const axios = require('axios');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const app = require('../src/app');
const Artifact = require('../src/models/Artifact');
const ChatThread = require('../src/models/ChatThread');
const { useFakeArtifacts } = require('./helpers/fakeArtifacts');
const { emailDraft } = require('../src/services/emailDrafts');
const { messageContextText } = require('../src/services/messageContext');
const { readAIStream } = require('../src/services/scheduleRunner');

const userId = new mongoose.Types.ObjectId().toString();
const threadId = new mongoose.Types.ObjectId().toString();
const token = jwt.sign({ sub: userId, role: 'Student', type: 'access' }, process.env.JWT_SECRET);
const DRAFT = {
  to: ['ali@example.com'],
  cc: [],
  bcc: [],
  subject: 'Quiz tomorrow',
  body: 'Hi Ali,\n\nThe quiz is tomorrow at 9.\n\nSara',
};

let baseUrl;
let server;

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server?.close());

async function api(method, route, body) {
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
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

// Stands in for the chat thread's draft: records the claim and the later status writes.
function fakeDraftStore(t, { claimable = true, current = null } = {}) {
  const store = { claims: [], writes: [], lookups: 0 };
  t.mock.method(ChatThread, 'findOneAndUpdate', (filter, update, options) => {
    store.claims.push({ filter, update, options });
    return query(claimable ? { _id: threadId } : null);
  });
  t.mock.method(ChatThread, 'findOne', () => {
    store.lookups += 1;
    return query(current ? { _id: threadId, messages: [{ role: 'assistant', emailDraft: current }] } : null);
  });
  t.mock.method(ChatThread, 'updateOne', async (filter, update) => {
    store.writes.push({ filter, update });
    return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
  });
  return store;
}

function fakeAIEngine(t, respond) {
  const calls = [];
  t.mock.method(axios, 'post', async (url, body, options) => {
    calls.push({ url, body, headers: options?.headers });
    return respond(url, body);
  });
  return calls;
}

const sendRoute = `/api/ai/threads/${threadId}/messages/2/email`;

test('drafts are cleaned, and anything that is not a valid draft is refused', () => {
  assert.deepEqual(emailDraft({
    to: [' Ali@Example.com', 'ali@example.com', 'sara@school.edu'],
    subject: '  Quiz   tomorrow ',
    body: 'Hi\r\nthere  ',
  }), {
    to: ['Ali@Example.com', 'sara@school.edu'], cc: [], bcc: [], subject: 'Quiz tomorrow', body: 'Hi\nthere', attachmentIds: [],
  });
  const fileId = new mongoose.Types.ObjectId().toString();
  assert.deepEqual(emailDraft({ ...DRAFT, attachments: [fileId, { id: fileId }] }).attachmentIds, [fileId]);
  for (const invalid of [
    null,
    { to: [], body: 'Hi' },
    { to: 'ali@example.com', body: 'Hi' },
    { to: ['not-an-address'], body: 'Hi' },
    { to: ['ali@example.com'], body: '   ' },
    { to: ['ali@example.com'], subject: 'x'.repeat(251), body: 'Hi' },
    { to: Array.from({ length: 11 }, (_, n) => `u${n}@example.com`), body: 'Hi' },
    { to: ['ali@example.com'], cc: ['bad'], body: 'Hi' },
    { to: ['ali@example.com'], body: 'Hi', attachments: ['not-an-id'] },
    { to: ['ali@example.com'], body: 'Hi', attachments: Array.from({ length: 6 }, () => new mongoose.Types.ObjectId().toString()) },
  ]) {
    assert.equal(emailDraft(invalid), null, JSON.stringify(invalid));
  }
});

test('a reply keeps its email draft unsent, and the draft stays in the chat context', async (t) => {
  const thread = { _id: threadId, userId, messages: [{ role: 'user', text: 'Email Ali about the quiz' }], save: async () => {} };
  t.mock.method(ChatThread, 'findOne', () => query(thread));

  const saved = await api('POST', `/api/ai/threads/${threadId}/messages`, {
    role: 'assistant', text: 'Your draft is ready to review.', emailDraft: { ...DRAFT, status: 'sent' },
  });

  assert.equal(saved.status, 200);
  assert.deepEqual(
    thread.messages.at(-1).emailDraft,
    { ...DRAFT, attachments: [], status: 'draft' },
    'a reply cannot claim its draft was sent',
  );
  assert.equal(
    messageContextText(thread.messages.at(-1)),
    'Your draft is ready to review.\n[Email draft (draft) to: ali@example.com; subject: "Quiz tomorrow"]\n'
      + 'Hi Ali,\n\nThe quiz is tomorrow at 9.\n\nSara\n[End of email draft]',
  );

  const invalid = await api('POST', `/api/ai/threads/${threadId}/messages`, {
    role: 'assistant', text: 'Draft', emailDraft: { ...DRAFT, to: ['nobody'] },
  });
  assert.equal(invalid.status, 400);
});

test('Send sends the reviewed draft once, from the user, and marks it sent', async (t) => {
  const store = fakeDraftStore(t);
  const calls = fakeAIEngine(t, async () => ({ data: { status: 'sent', messageId: 'msg-1' } }));
  const edited = { ...DRAFT, to: ['ali@example.com', 'sara@example.com'], body: 'Hi both,\n\nEdited.' };

  const response = await api('POST', sendRoute, edited);

  assert.equal(response.status, 200);
  assert.equal(response.body.emailDraft.status, 'sent');
  assert.equal(response.body.messageId, 'msg-1');
  // Claimed first, so a second click or tab cannot send it again.
  const [{ filter, update }] = store.claims;
  assert.equal(filter._id, threadId);
  assert.equal(filter['messages.2.role'], 'assistant');
  assert.deepEqual(filter.$or[0]['messages.2.emailDraft.status'].$in, ['draft', 'failed']);
  assert.equal(filter.$or[1]['messages.2.emailDraft.status'], 'sending');
  assert.equal(update.$set['messages.2.emailDraft'].status, 'sending');
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/integrations\/gmail\/send$/);
  assert.deepEqual(calls[0].body, { ...edited, attachments: [] });
  assert.equal(calls[0].headers.Authorization, `Bearer ${token}`);
  const marked = store.writes.at(-1).update.$set['messages.2.emailDraft'];
  assert.equal(marked.status, 'sent');
  assert.ok(marked.sentAt);
});

test('the claim survives the app\'s query sanitizing', async (t) => {
  const store = fakeDraftStore(t);
  fakeAIEngine(t, async () => ({ data: { status: 'sent' } }));
  await api('POST', sendRoute, DRAFT);
  const { filter, update } = store.claims[0];

  // The recorded objects themselves: copying them would drop mongoose.trusted()'s marker.
  const query = ChatThread.find().cast(ChatThread, mongoose.sanitizeFilter(filter));
  assert.deepEqual(query.$or[0]['messages.2.emailDraft.status'].$in, ['draft', 'failed']);
  assert.ok(query.$or[1]['messages.2.emailDraft.attemptedAt'].$lt instanceof Date);
  const cast = ChatThread.find()._castUpdate(update);
  assert.equal(cast.$set['messages.2.emailDraft'].status, 'sending');
});

test('a draft that was already sent is never sent again', async (t) => {
  const store = fakeDraftStore(t, { claimable: false, current: { ...DRAFT, status: 'sent' } });
  const calls = fakeAIEngine(t, async () => ({ data: {} }));

  const response = await api('POST', sendRoute, DRAFT);

  assert.equal(response.status, 409);
  assert.equal(response.body.code, 'EMAIL_ALREADY_SENT');
  assert.equal(calls.length, 0);
  assert.equal(store.lookups, 1);
});

test('Gmail problems are shown on the draft so it can be sent again', async (t) => {
  const store = fakeDraftStore(t);
  fakeAIEngine(t, async () => {
    throw Object.assign(new Error('Request failed'), {
      response: { status: 409, data: { detail: { error: 'Connect Gmail on the Connected apps page before sending email.', code: 'GMAIL_NOT_CONNECTED' } } },
    });
  });

  const response = await api('POST', sendRoute, DRAFT);

  assert.equal(response.status, 409);
  assert.equal(response.body.code, 'GMAIL_NOT_CONNECTED');
  const failed = store.writes.at(-1).update.$set['messages.2.emailDraft'];
  assert.equal(failed.status, 'failed');
  assert.match(failed.error, /Connect Gmail/);
});

test('a send that times out is not reported as failed, since it may have gone out', async (t) => {
  fakeDraftStore(t);
  fakeAIEngine(t, async () => { throw Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }); });

  const response = await api('POST', sendRoute, DRAFT);

  assert.equal(response.status, 504);
  assert.equal(response.body.code, 'EMAIL_SEND_UNCONFIRMED');
  assert.match(response.body.error, /Sent folder/);
});

test('Send refuses invalid drafts and positions before touching the chat', async (t) => {
  const store = fakeDraftStore(t);
  const calls = fakeAIEngine(t, async () => ({ data: {} }));

  assert.equal((await api('POST', sendRoute, { ...DRAFT, to: ['nope'] })).status, 400);
  assert.equal((await api('POST', `/api/ai/threads/${threadId}/messages/200/email`, DRAFT)).status, 400);
  assert.equal((await api('POST', `/api/ai/threads/not-a-thread/messages/2/email`, DRAFT)).status, 400);
  assert.equal(store.claims.length, 0);
  assert.equal(calls.length, 0);
});

test('a scheduled run keeps a valid draft for the user to send later', async () => {
  const frames = [
    `data: ${JSON.stringify({ text: 'Draft ready.' })}\n\n`,
    `data: ${JSON.stringify({ emailDraft: { ...DRAFT, to: ['bad'] } })}\n\n`,
    `data: ${JSON.stringify({ emailDraft: DRAFT })}\n\n`,
    'data: [DONE]\n\n',
  ];
  const result = await readAIStream((async function* stream() { yield* frames; }()));

  assert.deepEqual(result.emailDraft, { ...DRAFT, attachmentIds: [] });
});

// Workspace files: the user's own PDF, one shared with them, and someone else's private file.
async function workspaceFiles(t) {
  useFakeArtifacts(t);
  const otherUser = new mongoose.Types.ObjectId().toString();
  const file = (fields) => Artifact.create({ source: 'ai', type: 'file', mimeType: 'application/pdf', ...fields });
  const own = await file({
    userId, title: 'Recursion notes', fileUrl: '/uploads/workspace/0b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.pdf',
    originalFilename: 'recursion-notes.pdf', fileSize: 1200,
  });
  const shared = await file({
    userId: otherUser, title: 'Class slides', fileUrl: '/uploads/workspace/1b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.pdf',
    originalFilename: 'slides.pdf', fileSize: 3400, sharedWith: [{ userId, email: 'me@example.com', permission: 'view' }],
  });
  const privateFile = await file({
    userId: otherUser, title: 'Private', fileUrl: '/uploads/workspace/2b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.pdf',
    originalFilename: 'private.pdf', fileSize: 10,
  });
  return { own: String(own._id), shared: String(shared._id), privateFile: String(privateFile._id) };
}

test('a draft keeps the Workspace files the user may open as attachments', async (t) => {
  const files = await workspaceFiles(t);
  const thread = { _id: threadId, userId, messages: [{ role: 'user', text: 'Email my notes' }], save: async () => {} };
  t.mock.method(ChatThread, 'findOne', () => query(thread));

  const saved = await api('POST', `/api/ai/threads/${threadId}/messages`, {
    role: 'assistant', text: 'Draft ready.', emailDraft: { ...DRAFT, attachments: [files.own, files.shared, files.privateFile] },
  });

  assert.equal(saved.status, 200);
  assert.deepEqual(thread.messages.at(-1).emailDraft.attachments, [
    { id: files.own, title: 'Recursion notes', filename: 'recursion-notes.pdf', mimeType: 'application/pdf', size: 1200 },
    { id: files.shared, title: 'Class slides', filename: 'slides.pdf', mimeType: 'application/pdf', size: 3400 },
  ], "someone else's private file is left out");
  assert.match(messageContextText(thread.messages.at(-1)), /attachments: recursion-notes\.pdf \(id [a-f0-9]{24}\), slides\.pdf/);
});

test('Send attaches each file by its stored location, checked again at sending time', async (t) => {
  const files = await workspaceFiles(t);
  const store = fakeDraftStore(t);
  const calls = fakeAIEngine(t, async () => ({ data: { status: 'sent' } }));

  const response = await api('POST', sendRoute, { ...DRAFT, attachments: [{ id: files.own }, files.shared] });

  assert.equal(response.status, 200);
  assert.deepEqual(calls[0].body.attachments, [
    { name: 'recursion-notes.pdf', mimeType: 'application/pdf', url: '/uploads/workspace/0b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.pdf' },
    { name: 'slides.pdf', mimeType: 'application/pdf', url: '/uploads/workspace/1b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.pdf' },
  ]);
  assert.deepEqual(
    store.writes.at(-1).update.$set['messages.2.emailDraft'].attachments.map(({ filename }) => filename),
    ['recursion-notes.pdf', 'slides.pdf'],
  );
});

test('Send refuses attachments that are gone or too large, before claiming the draft', async (t) => {
  const files = await workspaceFiles(t);
  const store = fakeDraftStore(t);
  const calls = fakeAIEngine(t, async () => ({ data: {} }));

  const unavailable = await api('POST', sendRoute, { ...DRAFT, attachments: [files.own, files.privateFile] });
  assert.equal(unavailable.status, 404);
  assert.equal(unavailable.body.code, 'EMAIL_ATTACHMENT_UNAVAILABLE');

  await Artifact.findOneAndUpdate({ _id: files.own }, { $set: { fileSize: 21 * 1024 * 1024 } });
  const tooLarge = await api('POST', sendRoute, { ...DRAFT, attachments: [files.own] });
  assert.equal(tooLarge.status, 413);
  assert.equal(tooLarge.body.code, 'EMAIL_ATTACHMENTS_TOO_LARGE');

  assert.equal(store.claims.length, 0);
  assert.equal(calls.length, 0);
});
