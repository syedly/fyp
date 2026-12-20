const fs = require('fs');
const os = require('os');
const path = require('path');
const { once } = require('events');
const test = require('node:test');
const assert = require('node:assert/strict');

// Set before the app loads: uploads go to a temporary folder and tokens use a test secret.
const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edupulse-uploads-'));
process.env.UPLOADS_DIR = uploadsDir;
process.env.JWT_SECRET = 'artifact-test-secret';
// Fake Cloudinary settings shadow the real ones in .env (dotenv never overrides), and new files stay local.
Object.assign(process.env, {
  MEDIA_STORAGE: 'local',
  CLOUDINARY_CLOUD_NAME: 'testcloud',
  CLOUDINARY_API_KEY: 'test-key',
  CLOUDINARY_API_SECRET: 'test-secret',
  CLOUDINARY_FOLDER: 'edupulse-test',
  OPENROUTER_ENCRYPTION_KEY: 'ab'.repeat(32),
});

const { Readable } = require('stream');
const axios = require('axios');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { v2: cloudinary } = require('cloudinary');
const app = require('../src/app');
const AIProfile = require('../src/models/AIProfile');
const Artifact = require('../src/models/Artifact');
const ChatThread = require('../src/models/ChatThread');
const Schedule = require('../src/models/Schedule');
const { encryptSecret } = require('../src/services/secretEncryption');
const { useFakeArtifacts } = require('./helpers/fakeArtifacts');

const userId = new mongoose.Types.ObjectId().toString();
const otherUserId = new mongoose.Types.ObjectId().toString();
const CLOUDINARY_PDF_KEY = 'edupulse-test/workspace/0b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.pdf';
const CLOUDINARY_IMAGE_URL = 'https://res.cloudinary.com/testcloud/image/upload/v1700000000/edupulse-test/generated/0b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.webp';
const token = jwt.sign({ sub: userId, role: 'Student', type: 'access' }, process.env.JWT_SECRET);
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n');
const PNG_BYTES = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
let baseUrl;
let server;

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  server?.close();
  fs.rmSync(uploadsDir, { recursive: true, force: true });
});

async function api(method, route, body, { auth = true } = {}) {
  const isForm = body instanceof FormData;
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      ...(auth ? { Authorization: `Bearer ${token}` } : {}),
      ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body && !isForm ? JSON.stringify(body) : body,
  });
  return { status: response.status, body: await response.json().catch(() => null), headers: response.headers };
}

function fileForm(bytes, filename, type, fields = {}, fieldName = 'file') {
  const form = new FormData();
  form.append(fieldName, new Blob([bytes], { type }), filename);
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  return form;
}

function workspaceFilePath(fileUrl) {
  return path.join(uploadsDir, 'workspace', path.basename(fileUrl));
}

// Records chat-thread writes (linking saves to messages, unlinking deleted items) instead of sending them.
function recordChatWrites(t) {
  const writes = [];
  for (const method of ['updateOne', 'updateMany']) {
    t.mock.method(ChatThread, method, async (filter, update) => {
      writes.push({ method, filter, update });
      return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
    });
  }
  return writes;
}

// Removes files a test stored without deleting them through the API.
function removeStoredFiles(t, responses) {
  t.after(() => {
    for (const response of responses) {
      const fileUrl = response.body?.artifact?.fileUrl;
      if (fileUrl) fs.rmSync(workspaceFilePath(fileUrl), { force: true });
    }
  });
}

// A Mongoose-like query result: awaitable, or read with .lean().
function query(value) {
  return {
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
    lean: async () => value,
  };
}

test('an artifact starts at v1 and in-place updates raise its version without creating a copy', async (t) => {
  const rows = useFakeArtifacts(t);

  const created = await api('POST', '/api/artifacts', {
    type: 'quiz',
    title: 'Python quiz',
    content: '1. What does len([1, 2]) return?',
    tags: ['python'],
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.artifact.version, 1);
  assert.equal(created.body.artifact.source, 'ai');
  const id = created.body.artifact._id;

  const appended = await api('PATCH', `/api/artifacts/${id}`, {
    appendContent: '2. (Hard) What is the output of [x * 2 for x in range(3)]?',
    expectedVersion: 1,
  });
  assert.equal(appended.status, 200);
  assert.equal(appended.body.artifact._id, id);
  assert.equal(appended.body.artifact.version, 2);
  assert.equal(
    appended.body.artifact.content,
    '1. What does len([1, 2]) return?\n\n2. (Hard) What is the output of [x * 2 for x in range(3)]?',
  );

  const renamed = await api('PATCH', `/api/artifacts/${id}`, { title: 'Python loops quiz' });
  assert.equal(renamed.body.artifact.version, 3);
  assert.equal(rows.length, 1, 'updates must change the same document, never add one');

  const unchanged = await api('PATCH', `/api/artifacts/${id}`, { title: 'Python loops quiz' });
  assert.equal(unchanged.status, 200);
  assert.equal(unchanged.body.updated, false);
  assert.equal(unchanged.body.artifact.version, 3);

  const stale = await api('PATCH', `/api/artifacts/${id}`, { appendContent: '3. Extra', expectedVersion: 2 });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, 'ARTIFACT_VERSION_CONFLICT');

  const listed = await api('GET', '/api/artifacts');
  assert.equal(listed.body.artifacts.length, 1);
  assert.equal(listed.body.artifacts[0].version, 3);
  assert.equal('content' in listed.body.artifacts[0], false, 'lists omit content');
  assert.equal(rows.length, 1);
});

test('saving the same chat message twice returns the existing Workspace item', async (t) => {
  const rows = useFakeArtifacts(t);
  const threadId = new mongoose.Types.ObjectId().toString();
  const scheduleId = new mongoose.Types.ObjectId();
  t.mock.method(ChatThread, 'exists', async () => ({ _id: threadId }));
  t.mock.method(Schedule, 'findOne', () => ({ select: () => ({ lean: async () => ({ _id: scheduleId }) }) }));
  const writes = recordChatWrites(t);
  const save = () => api('POST', '/api/artifacts', {
    type: 'summary',
    title: 'Scheduled Python review',
    content: 'Loops repeat work.',
    threadId,
    messageIndex: 3,
  });

  const first = await save();
  const second = await save();

  assert.equal(first.status, 201);
  assert.equal(first.body.artifact.source, 'schedule');
  assert.equal(first.body.artifact.scheduleId, scheduleId.toString());
  assert.equal(second.status, 200);
  assert.equal(second.body.created, false);
  assert.equal(second.body.artifact._id, first.body.artifact._id);
  assert.equal(rows.length, 1);

  // Both saves make sure the chat message carries a short reference to the item, at most once.
  const ref = { id: first.body.artifact._id, title: 'Scheduled Python review', type: 'summary', version: 1, action: 'created' };
  assert.deepEqual(writes.map(({ method }) => method), ['updateOne', 'updateOne']);
  for (const { filter, update } of writes) {
    assert.equal(filter._id, threadId);
    assert.equal(filter['messages.3.role'], 'assistant');
    assert.equal(filter['messages.3.artifacts.id'].$ne, ref.id);
    assert.deepEqual(update, { $push: { 'messages.3.artifacts': ref } });
  }
});

test('saving from a chat message that is not an assistant reply is refused', async (t) => {
  const rows = useFakeArtifacts(t);
  const threadId = new mongoose.Types.ObjectId().toString();
  t.mock.method(ChatThread, 'exists', async (filter) => (
    Object.keys(filter).some((key) => key.startsWith('messages.')) ? null : { _id: threadId }
  ));
  t.mock.method(Schedule, 'findOne', () => ({ select: () => ({ lean: async () => null }) }));
  const writes = recordChatWrites(t);

  const response = await api('POST', '/api/artifacts', {
    type: 'note', title: 'Notes', content: 'Text', threadId, messageIndex: 40,
  });

  assert.equal(response.status, 404);
  assert.equal(response.body.code, 'CHAT_MESSAGE_NOT_FOUND');
  assert.equal(rows.length, 0);
  assert.deepEqual(writes, []);
});

test('a user file uploads to the Workspace, is served cross-origin, and deletes cleanly', async (t) => {
  const rows = useFakeArtifacts(t);
  const writes = recordChatWrites(t);

  const uploaded = await api('POST', '/api/artifacts/upload', fileForm(
    PDF_BYTES, 'Lecture 3 – Loops.pdf', 'application/pdf', { tags: 'python, lectures' },
  ));
  assert.equal(uploaded.status, 201);
  const { artifact } = uploaded.body;
  assert.equal(artifact.source, 'upload');
  assert.equal(artifact.type, 'file');
  assert.equal(artifact.title, 'Lecture 3 – Loops');
  assert.equal(artifact.originalFilename, 'Lecture 3 – Loops.pdf');
  assert.equal(artifact.mimeType, 'application/pdf');
  assert.equal(artifact.fileSize, PDF_BYTES.length);
  assert.deepEqual(artifact.tags, ['python', 'lectures']);
  assert.match(artifact.fileUrl, /^\/uploads\/workspace\/[a-f0-9-]{36}\.pdf$/);
  assert.equal(artifact.storageProvider, 'local');
  assert.equal(artifact.storageKey, path.basename(artifact.fileUrl));
  assert.equal(artifact.resourceType, 'raw');
  assert.ok(fs.existsSync(workspaceFilePath(artifact.fileUrl)));

  const served = await fetch(`${baseUrl}${artifact.fileUrl}`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'application/pdf');
  assert.equal(served.headers.get('cross-origin-resource-policy'), 'cross-origin');
  assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), PDF_BYTES);

  const deleted = await api('DELETE', `/api/artifacts/${artifact._id}`);
  assert.equal(deleted.status, 200);
  assert.equal(deleted.body.fileRemoved, true);
  assert.equal(fs.existsSync(workspaceFilePath(artifact.fileUrl)), false);
  assert.equal(rows.length, 0);
  assert.equal((await fetch(`${baseUrl}${artifact.fileUrl}`)).status, 404);
  // Chats stop referring to (or pinning) the deleted item.
  assert.deepEqual(writes.map(({ method }) => method), ['updateMany']);
  assert.deepEqual(writes[0].update, { $pull: {
    'messages.$[].artifacts': { id: artifact._id },
    'messages.$[].pinnedArtifacts': { id: artifact._id },
    pinnedArtifacts: { id: artifact._id },
  } });
});

test('deleting an upload kept in Cloudinary still deletes the item when the key may not delete the file', async (t) => {
  const rows = useFakeArtifacts(t);
  recordChatWrites(t);
  t.mock.method(console, 'warn', () => {});
  const destroyed = [];
  t.mock.method(cloudinary.uploader, 'destroy', async (publicId, options) => {
    destroyed.push({ publicId, resourceType: options.resource_type });
    throw { http_code: 403, message: 'Request forbidden due to missing permissions (actions=["delete"])' };
  });
  const stored = await Artifact.create({
    userId,
    source: 'upload',
    type: 'file',
    title: 'Lecture 4',
    fileUrl: `https://res.cloudinary.com/testcloud/raw/upload/v1/${CLOUDINARY_PDF_KEY}`,
    storageProvider: 'cloudinary',
    storageKey: CLOUDINARY_PDF_KEY,
    resourceType: 'raw',
    mimeType: 'application/pdf',
  });

  const response = await api('DELETE', `/api/artifacts/${stored._id}`);

  assert.equal(response.status, 200);
  assert.equal(response.body.fileRemoved, false);
  assert.match(response.body.warning, /lacks delete permission/);
  assert.deepEqual(destroyed, [{ publicId: CLOUDINARY_PDF_KEY, resourceType: 'raw' }]);
  assert.equal(rows.length, 0);
});

test('a list can refresh specific Workspace items by id', async (t) => {
  useFakeArtifacts(t);
  const make = async (title) => (await api('POST', '/api/artifacts', { type: 'note', title, content: title })).body.artifact;
  const alpha = await make('Alpha');
  const beta = await make('Beta');
  await make('Gamma');

  const listed = await api('GET', `/api/artifacts?ids=${alpha._id},${beta._id}`);

  assert.deepEqual(listed.body.artifacts.map(({ title }) => title).sort(), ['Alpha', 'Beta']);
  assert.equal((await api('GET', '/api/artifacts?ids=not-an-id')).status, 400);
});

test('pinned items are checked against the user and kept on the message and its chat', async (t) => {
  useFakeArtifacts(t);
  const notes = (await api('POST', '/api/artifacts', {
    type: 'note', title: 'Recursion notes', content: '# Recursion',
  })).body.artifact;
  const someoneElses = await Artifact.create({
    userId: otherUserId, source: 'ai', type: 'note', title: 'Private notes', content: 'Not yours',
  });
  const ref = { id: notes._id, title: 'Recursion notes', type: 'note', version: 1 };
  let created;
  t.mock.method(ChatThread, 'create', async (doc) => {
    created = doc;
    return { toObject: () => ({ _id: new mongoose.Types.ObjectId().toString(), ...doc }) };
  });

  const started = await api('POST', '/api/ai/threads', {
    message: 'Summarize these', pinnedArtifactIds: [notes._id, String(someoneElses._id)],
  });

  assert.equal(started.status, 201);
  assert.deepEqual(created.messages[0].pinnedArtifacts, [ref]);
  assert.deepEqual(created.pinnedArtifacts, [ref]);

  const threadId = new mongoose.Types.ObjectId().toString();
  const thread = { _id: threadId, userId, messages: [], save: async () => {} };
  t.mock.method(ChatThread, 'findOne', () => query(thread));
  const send = (body) => api('POST', `/api/ai/threads/${threadId}/messages`, body);

  assert.equal((await send({ role: 'user', text: 'Add an example', pinnedArtifactIds: [notes._id] })).status, 200);
  assert.deepEqual(thread.messages.at(-1).pinnedArtifacts, [ref]);
  assert.deepEqual(thread.pinnedArtifacts, [ref]);

  assert.equal((await send({ role: 'user', text: 'Thanks', pinnedArtifactIds: [] })).status, 200);
  assert.equal(thread.messages.at(-1).pinnedArtifacts, undefined);
  assert.deepEqual(thread.pinnedArtifacts, [], "unpinning everything clears the chat's pins");

  assert.equal((await send({ role: 'user', text: 'x', pinnedArtifactIds: ['bogus'] })).status, 400);
});

test("the chat proxy forwards only the user's own pinned items to the AI engine", async (t) => {
  useFakeArtifacts(t);
  const notes = (await api('POST', '/api/artifacts', { type: 'note', title: 'Mine', content: 'Mine' })).body.artifact;
  const someoneElses = await Artifact.create({
    userId: otherUserId, source: 'ai', type: 'note', title: 'Theirs', content: 'Theirs',
  });
  t.mock.method(AIProfile, 'findOne', () => ({
    select: async () => ({ provider: 'gemini', providerKeys: { gemini: encryptSecret('test-gemini-key') } }),
  }));
  let forwarded;
  t.mock.method(axios, 'post', async (url, body) => {
    forwarded = { url, body };
    return { status: 200, headers: { 'content-type': 'text/event-stream' }, data: Readable.from(['data: [DONE]\n\n']) };
  });

  const response = await fetch(`${baseUrl}/api/ai/chat`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: 'Summarize my pinned notes',
      contextView: { type: 'general', id: '/dashboard' },
      pinnedArtifactIds: [notes._id, String(someoneElses._id), 'bogus'],
    }),
  });

  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'data: [DONE]\n\n');
  assert.match(forwarded.url, /\/chat$/);
  assert.deepEqual(forwarded.body.pinnedArtifactIds, [notes._id]);
});

test('chat messages keep generated images from Cloudinary or this server, and refuse other URLs', async (t) => {
  const threadId = new mongoose.Types.ObjectId().toString();
  const thread = {
    _id: threadId, userId, messages: [{ role: 'user', text: 'Draw the water cycle' }], save: async () => {},
  };
  t.mock.method(ChatThread, 'findOne', () => query(thread));
  const reply = (imageUrl) => api('POST', `/api/ai/threads/${threadId}/messages`, {
    role: 'assistant', text: 'Here is the water cycle.', imageUrl, imageCaption: 'The water cycle',
  });

  for (const imageUrl of [CLOUDINARY_IMAGE_URL, '/uploads/generated/0b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.png']) {
    const saved = await reply(imageUrl);
    assert.equal(saved.status, 200, imageUrl);
    assert.equal(saved.body.thread.messages.at(-1).imageUrl, imageUrl);
  }
  // A reply whose image came without a caption is still saved, so the image stays in the chat's history.
  const uncaptioned = await api('POST', `/api/ai/threads/${threadId}/messages`, {
    role: 'assistant', text: 'Here is the water cycle.', imageUrl: CLOUDINARY_IMAGE_URL, imageCaption: '',
  });
  assert.equal(uncaptioned.status, 200);
  assert.equal(thread.messages.at(-1).imageUrl, CLOUDINARY_IMAGE_URL);
  assert.equal(thread.messages.at(-1).imageCaption, undefined);
  for (const imageUrl of [
    'https://example.com/pixel.png',
    CLOUDINARY_IMAGE_URL.replace('testcloud', 'othercloud'),
    CLOUDINARY_IMAGE_URL.replace('/generated/', '/workspace/'),
  ]) {
    assert.equal((await reply(imageUrl)).status, 400, imageUrl);
  }
});

test('a file the assistant made is an AI item linked to its chat, read-only, and deleted with its file', async (t) => {
  const rows = useFakeArtifacts(t);
  const threadId = new mongoose.Types.ObjectId().toString();
  t.mock.method(ChatThread, 'exists', async () => ({ _id: threadId }));
  t.mock.method(Schedule, 'findOne', () => ({ select: () => ({ lean: async () => null }) }));
  recordChatWrites(t);
  const markdown = '# Recursion notes\nA function that calls itself.';

  const uploaded = await api('POST', '/api/artifacts/upload', fileForm(PDF_BYTES, 'recursion-notes.pdf', 'application/pdf', {
    title: 'Recursion notes', source: 'ai', threadId, content: markdown,
  }));

  assert.equal(uploaded.status, 201);
  const { artifact } = uploaded.body;
  assert.equal(artifact.source, 'ai');
  assert.equal(artifact.type, 'file');
  assert.equal(String(artifact.threadId), threadId);
  assert.equal(artifact.content, markdown, 'the Markdown it was made from keeps it searchable and pinnable');
  assert.equal(artifact.mimeType, 'application/pdf');
  assert.match(artifact.fileUrl, /^\/uploads\/workspace\/[a-f0-9-]{36}\.pdf$/);

  const changed = await api('PATCH', `/api/artifacts/${artifact._id}`, { content: 'Something else' });
  assert.equal(changed.status, 400);
  assert.equal(changed.body.code, 'ARTIFACT_READ_ONLY');
  const renamed = await api('PATCH', `/api/artifacts/${artifact._id}`, { title: 'Recursion notes (PDF)' });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.body.artifact.version, 2);

  const deleted = await api('DELETE', `/api/artifacts/${artifact._id}`);
  assert.equal(deleted.body.fileRemoved, true);
  assert.equal(fs.existsSync(workspaceFilePath(artifact.fileUrl)), false);
  assert.equal(rows.length, 0);
});

test('a file made in a schedule chat is labelled a schedule item, and other chats are refused', async (t) => {
  useFakeArtifacts(t);
  const threadId = new mongoose.Types.ObjectId().toString();
  const scheduleId = new mongoose.Types.ObjectId();
  let threadExists = true;
  t.mock.method(ChatThread, 'exists', async () => (threadExists ? { _id: threadId } : null));
  t.mock.method(Schedule, 'findOne', () => ({ select: () => ({ lean: async () => ({ _id: scheduleId }) }) }));
  const upload = () => api('POST', '/api/artifacts/upload', fileForm('name,mark\nAli,9\n', 'marks.csv', 'text/csv', {
    title: 'Marks', source: 'ai', threadId,
  }));

  const scheduled = await upload();
  removeStoredFiles(t, [scheduled]);
  assert.equal(scheduled.status, 201);
  assert.equal(scheduled.body.artifact.source, 'schedule');
  assert.equal(String(scheduled.body.artifact.scheduleId), String(scheduleId));
  assert.equal(scheduled.body.artifact.content, 'name,mark\nAli,9\n', 'a text file keeps its own text');

  threadExists = false;
  assert.equal((await upload()).status, 404, "another user's chat cannot be linked");
});

test('a user upload cannot pose as an AI file or link itself to a chat', async (t) => {
  useFakeArtifacts(t);

  const uploaded = await api('POST', '/api/artifacts/upload', fileForm(PDF_BYTES, 'lecture.pdf', 'application/pdf', {
    threadId: new mongoose.Types.ObjectId().toString(), content: 'Pretend text',
  }));
  removeStoredFiles(t, [uploaded]);

  assert.equal(uploaded.status, 201);
  assert.equal(uploaded.body.artifact.source, 'upload');
  assert.equal(uploaded.body.artifact.threadId, null);
  assert.equal(uploaded.body.artifact.content, '');
  assert.equal((await api('POST', '/api/artifacts/upload', fileForm(PDF_BYTES, 'a.pdf', 'application/pdf', {
    source: 'teacher',
  }))).status, 400);
});

test('files that could run in the browser are rejected and never stored', async (t) => {
  const rows = useFakeArtifacts(t);
  for (const [bytes, filename, type] of [
    [Buffer.from('<script>alert(1)</script>'), 'page.html', 'text/html'],
    [Buffer.from('<svg onload="alert(1)"></svg>'), 'drawing.svg', 'image/svg+xml'],
    [Buffer.from('<script>alert(1)</script>'), 'fake.pdf', 'application/pdf'],
  ]) {
    const response = await api('POST', '/api/artifacts/upload', fileForm(bytes, filename, type));
    assert.equal(response.status, 400, filename);
    assert.equal(response.body.code, 'UNSUPPORTED_FILE');
  }
  assert.equal(rows.length, 0);
  assert.deepEqual(fs.readdirSync(path.join(uploadsDir, 'workspace'), { withFileTypes: true })
    .filter((entry) => entry.isFile()), []);
});

test('text uploads are searchable, read-only, and lists filter by type, source, and query', async (t) => {
  useFakeArtifacts(t);
  const notes = await api('POST', '/api/artifacts/upload', fileForm(
    Buffer.from('# Recursion\nA function that calls itself.'), 'recursion.md', 'text/markdown',
  ));
  assert.equal(notes.status, 201);
  assert.equal(notes.body.artifact.content, '# Recursion\nA function that calls itself.');
  await api('POST', '/api/artifacts', { type: 'note', title: 'Python notes', content: 'Lists and recursion.' });
  await api('POST', '/api/artifacts', { type: 'quiz', title: 'Biology quiz', content: 'Cells.' });

  const readOnly = await api('PATCH', `/api/artifacts/${notes.body.artifact._id}`, { content: 'Changed' });
  assert.equal(readOnly.status, 400);
  assert.equal(readOnly.body.code, 'ARTIFACT_READ_ONLY');
  const renamed = await api('PATCH', `/api/artifacts/${notes.body.artifact._id}`, { title: 'Recursion notes' });
  assert.equal(renamed.body.artifact.version, 2);

  const titles = async (query) => (await api('GET', `/api/artifacts?${query}`)).body.artifacts
    .map((artifact) => artifact.title).sort();
  assert.deepEqual(await titles('q=recursion'), ['Python notes', 'Recursion notes']);
  assert.deepEqual(await titles('source=upload'), ['Recursion notes']);
  assert.deepEqual(await titles('type=quiz,note'), ['Biology quiz', 'Python notes']);
  assert.deepEqual(await titles('source=ai&q=(cells'), []);
  assert.equal((await api('GET', '/api/artifacts?type=essay')).status, 400);
});

test('artifacts can only link files that belong to the user', async (t) => {
  useFakeArtifacts(t);
  const external = await api('POST', '/api/artifacts', {
    type: 'diagram', title: 'Tracker', fileUrl: 'https://example.com/pixel.png',
  });
  assert.equal(external.status, 400);

  const foreign = await api('POST', '/api/artifacts', {
    type: 'diagram', title: 'Someone else\'s file', fileUrl: '/uploads/workspace/0b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.png',
  });
  assert.equal(foreign.status, 404);

  const diagram = await api('POST', '/api/artifacts', {
    type: 'diagram', title: 'Mitosis', fileUrl: '/uploads/generated/0b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.png',
  });
  assert.equal(diagram.status, 201);
});

test('Workspace routes require a signed-in user', async () => {
  const response = await api('GET', '/api/artifacts', undefined, { auth: false });
  assert.equal(response.status, 401);
});

test('generated chat images upload and are served cross-origin for the client', async () => {
  const uploaded = await api('POST', '/api/media/upload', fileForm(PNG_BYTES, 'visual.png', 'image/png', {}, 'imageFile'));
  assert.equal(uploaded.status, 201);
  assert.match(uploaded.body.imageUrl, /^\/uploads\/generated\/[a-f0-9-]{36}\.png$/);

  const served = await fetch(`${baseUrl}${uploaded.body.imageUrl}`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/png');
  // helmet defaults to same-origin, which would stop the client (another origin) showing the image.
  assert.equal(served.headers.get('cross-origin-resource-policy'), 'cross-origin');

  const mislabelled = await api('POST', '/api/media/upload', fileForm(PNG_BYTES, 'visual.jpg', 'image/jpeg', {}, 'imageFile'));
  assert.equal(mislabelled.status, 400);
});
