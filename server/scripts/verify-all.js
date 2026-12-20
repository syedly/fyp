#!/usr/bin/env node
/**
 * EduPulse end-to-end API verification (`npm run verify` in server/).
 *
 * - Uses a SEPARATE database on the same cluster ("edupulse_verify", or VERIFY_DB_NAME), derived from MONGODB_URI.
 *   It refuses to run against the main database or when NODE_ENV=production.
 * - Starts its own server on VERIFY_PORT (default 5055) pointed at that database, with Stripe and SMTP switched off
 *   (so demo payments are used and no email is sent), creates everything it needs, and deletes it all afterwards.
 * - The AI engine must be running (AI_ENGINE_URL) for the AI checks; otherwise they are SKIPPED.
 * - Prints PASS / FAIL / SKIPPED per check and exits with code 1 if anything failed.
 * Never prints .env values.
 */
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const SERVER_DIR = path.join(__dirname, '..');
require('dotenv').config({ path: path.join(SERVER_DIR, '.env'), quiet: true });
const dns = require('dns');
const mongoose = require('mongoose');

const User = require('../src/models/User');
const Quiz = require('../src/models/Quiz');
const QuizSubmission = require('../src/models/QuizSubmission');
const Product = require('../src/models/Product');
const PurchaseLedger = require('../src/models/PurchaseLedger');
const Attendance = require('../src/models/Attendance');
const AIProfile = require('../src/models/AIProfile');
const { decryptSecret } = require('../src/services/secretEncryption');
const { loadUserAISettings } = require('../src/services/userAIProfile');

const VERIFY_DB = process.env.VERIFY_DB_NAME || 'edupulse_verify';
const PORT = process.env.VERIFY_PORT || '5055';
const API = `http://localhost:${PORT}/api`;
const AI_URL = process.env.AI_ENGINE_URL || 'http://localhost:8000';
const SAMPLE_FILE = 'cs-illustrated-sample.pdf';
const PASSWORD = 'Password123';

// ---------------------------------------------------------------------------- helpers

// mongodb(+srv)://user:pass@host[,host2]/<db>?options  ->  db name / same URI with another db
const URI_RE = /^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/([^?]*))?(\?.*)?$/;
function databaseName(uri) {
  const m = URI_RE.exec(uri);
  return (m && decodeURIComponent(m[2] || '')) || 'test'; // the driver's default when the URI names none
}
function withDatabase(uri, name) {
  const m = URI_RE.exec(uri);
  if (!m) throw new Error('MONGODB_URI is not a mongodb:// or mongodb+srv:// URI');
  return `${m[1]}/${encodeURIComponent(name)}${m[3] || ''}`;
}

const results = [];
async function check(name, fn) {
  try {
    const r = await fn();
    results.push({ name, result: r.skip ? 'SKIPPED' : r.ok ? 'PASS' : 'FAIL', detail: r.detail || '' });
  } catch (err) {
    results.push({ name, result: 'FAIL', detail: `error: ${err.message}` });
  }
  const last = results[results.length - 1];
  console.log(`${last.result.padEnd(7)} ${name}${last.detail ? `  —  ${last.detail}` : ''}`);
}
const pass = (ok, detail) => ({ ok: !!ok, detail });
const skip = (detail) => ({ skip: true, detail });

async function call(method, p, token, body, { raw = false, headers = {}, timeoutMs = 30000 } = {}) {
  const res = await fetch(API + p, {
    method,
    headers: { ...(body !== undefined && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === 'string' || body instanceof FormData ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = raw ? Buffer.from(await res.arrayBuffer()) : await res.json().catch(() => ({}));
  return { status: res.status, data, headers: res.headers };
}
const short = (v) => JSON.stringify(v).slice(0, 120);
const refreshCookie = (res) => (res.headers.getSetCookie?.() || []).find((c) => c.startsWith('refreshToken='))?.split(';')[0];

function startServer(uri) {
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: SERVER_DIR,
    // dotenv never overrides variables that are already set, so these win over server/.env:
    env: {
      ...process.env,
      MONGODB_URI: uri,
      PORT,
      NODE_ENV: 'development',
      STRIPE_SECRET_KEY: '',
      SMTP_HOST: '',
      SCHEDULES_ENABLED: 'false',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start within 45 s')), 45000);
    const poll = setInterval(() => {
      if (/MongoDB connection failed/.test(log)) { clearInterval(poll); clearTimeout(timer); reject(new Error('server could not connect to MongoDB (Atlas IP access list?)')); }
      if (/MongoDB connected/.test(log)) { clearInterval(poll); clearTimeout(timer); resolve(); }
    }, 250);
    child.on('exit', (code) => { clearInterval(poll); clearTimeout(timer); reject(new Error(`server exited with code ${code}`)); });
  });
  return { child, ready, getLog: () => log.replace(/mongodb(\+srv)?:\/\/\S+/g, '<uri hidden>') };
}

async function dropVerifyDatabase() {
  const db = mongoose.connection.db;
  if (db.databaseName !== VERIFY_DB) throw new Error(`refusing to drop "${db.databaseName}"`);
  try {
    await db.dropDatabase();
  } catch {
    // Without the dropDatabase privilege, empty it collection by collection instead.
    for (const c of await db.listCollections().toArray()) await db.dropCollection(c.name);
  }
}

// ---------------------------------------------------------------------------- the checks

async function runChecks() {
  const stamp = Date.now();
  const email = (who) => `verify-${who}-${stamp}@edupulse.test`;
  const register = (who, role) => call('POST', '/auth/register', null, { name: `Verify ${who}`, email: email(who), password: PASSWORD, role });
  const ctx = {};

  // ----- auth
  await check('auth: register teacher, second teacher, 2 students and an outsider', async () => {
    const r = await Promise.all([register('teacher', 'Teacher'), register('teacher2', 'Teacher'), register('s1', 'Student'), register('s2', 'Student'), register('outsider', 'Student')]);
    [ctx.teacher, ctx.teacher2, ctx.s1, ctx.s2, ctx.outsider] = r.map((x) => x.data.accessToken);
    return pass(r.every((x) => x.status === 201 && x.data.accessToken), r.map((x) => x.status).join(' '));
  });
  await check('auth: login sets a refresh cookie; refresh works', async () => {
    const login = await call('POST', '/auth/login', null, { email: email('s1'), password: PASSWORD });
    ctx.s1Cookie = refreshCookie(login);
    const refresh = await call('POST', '/auth/refresh', null, undefined, { headers: { Cookie: ctx.s1Cookie } });
    ctx.s1RefreshToken = ctx.s1Cookie?.split('=')[1];
    return pass(login.status === 200 && ctx.s1Cookie && refresh.status === 200 && refresh.data.accessToken, `login ${login.status}, refresh ${refresh.status}`);
  });
  await check('auth: token types (refresh token as Bearer -> 401, access token at /auth/refresh -> 401)', async () => {
    const login = await call('POST', '/auth/login', null, { email: email('s2'), password: PASSWORD });
    const refreshTok = refreshCookie(login)?.split('=')[1];
    const a = await call('GET', '/auth/me', refreshTok);
    const b = await call('POST', '/auth/refresh', null, undefined, { headers: { Cookie: `refreshToken=${login.data.accessToken}` } });
    ctx.s2 = login.data.accessToken;
    return pass(a.status === 401 && b.status === 401, `refresh-as-bearer ${a.status}, access-at-refresh ${b.status}`);
  });
  await check('skills: built-in settings and custom skills are user-scoped', async () => {
    const ownCatalog = await call('GET', '/skills', ctx.teacher);
    const otherCatalog = await call('GET', '/skills', ctx.outsider);
    const enabled = await call('PUT', '/skills/builtins/build_study_plan', ctx.teacher, { enabled: true });
    const created = await call('POST', '/skills/custom', ctx.teacher, {
      name: `Verify Skill ${stamp}`,
      description: 'A private verification skill for test coverage.',
      instructions: 'Ask the learner what topic they want to review, then guide a short practice session.',
      action: 'none',
    });
    const customId = created.data.skill?.id;
    const renamed = customId
      ? await call('PATCH', `/skills/custom/${customId}`, ctx.teacher, {
        name: `Verify Skill Updated ${stamp}`,
        description: 'An updated private verification skill.',
      })
      : { status: 0 };
    const [ownActive, otherActive] = await Promise.all([
      call('GET', '/skills/active', ctx.teacher),
      call('GET', '/skills/active', ctx.outsider),
    ]);
    const disabled = customId
      ? await call('PATCH', `/skills/custom/${customId}`, ctx.teacher, { enabled: false })
      : { status: 0 };
    const afterDisable = await call('GET', '/skills/active', ctx.teacher);
    const removed = customId
      ? await call('DELETE', `/skills/custom/${customId}`, ctx.teacher)
      : { status: 0 };
    return pass(
      ownCatalog.status === 200 && otherCatalog.status === 200
      && ownCatalog.data.builtInSkills.some((skill) => skill.id === 'create_quiz' && skill.enabled)
      && enabled.status === 200 && created.status === 201
      && renamed.status === 200 && renamed.data.skill?.name === `Verify Skill Updated ${stamp}`
      && ownActive.data.enabledBuiltIns.includes('build_study_plan')
      && ownActive.data.customSkills.some((skill) => skill.id === customId)
      && !otherActive.data.enabledBuiltIns.includes('build_study_plan')
      && !otherActive.data.customSkills.some((skill) => skill.id === customId)
      && disabled.status === 200
      && !afterDisable.data.customSkills.some((skill) => skill.id === customId)
      && removed.status === 200,
      `catalog ${ownCatalog.status}, custom create ${created.status}, other-user isolation ${otherActive.status}`,
    );
  });
  await check('chat threads: messages persist, quiz cards reload, and threads stay user-scoped', async () => {
    const created = await call('POST', '/ai/threads', ctx.s1, {
      message: 'Create a quiz about photosynthesis',
      attachmentNames: ['notes.pdf'],
    });
    const threadId = created.data.thread?._id;
    if (created.status !== 201 || !threadId) {
      return pass(false, `create ${created.status}`);
    }
    const appended = await call('POST', `/ai/threads/${threadId}/messages`, ctx.s1, {
      role: 'assistant',
      text: 'How many questions should it have?',
      thinking: 'I should ask for the missing question count.',
      thinkingStatus: 'available',
      provider: 'gemini',
      contextUsage: {
        usedTokens: 12500,
        maxTokens: 400000,
        percentage: 3.13,
        compacted: false,
        compacting: false,
        summaryTokens: 0,
        recentMessagesTokens: 9000,
        systemAndMemoryTokens: 3500,
        recentMessageCount: 2,
        summarizedUpTo: -1,
      },
      quizCreated: {
        id: '507f1f77bcf86cd799439011',
        title: 'Saved quiz',
        questionCount: 3,
        mode: 'peer-to-peer',
        path: '/quiz/507f1f77bcf86cd799439011/take',
        accessCode: null,
      },
    });
    const loaded = await call('GET', `/ai/threads/${threadId}`, ctx.s1);
    const mine = await call('GET', '/ai/threads', ctx.s1);
    const other = await call('GET', `/ai/threads/${threadId}`, ctx.s2);
    const otherList = await call('GET', '/ai/threads', ctx.s2);
    return pass(appended.status === 200 && loaded.status === 200
      && loaded.data.thread.messages.length === 2
      && loaded.data.thread.messages[0].attachmentNames[0] === 'notes.pdf'
      && loaded.data.thread.messages[1].quizCreated?.title === 'Saved quiz'
      && loaded.data.thread.messages[1].thinking === 'I should ask for the missing question count.'
      && loaded.data.thread.messages[1].thinkingStatus === 'available'
      && loaded.data.thread.messages[1].provider === 'gemini'
      && loaded.data.thread.summary === ''
      && loaded.data.thread.summarizedUpTo === -1
      && loaded.data.thread.contextUsage?.usedTokens === 12500
      && mine.data.threads.some((thread) => thread._id === threadId)
      && other.status === 404 && !otherList.data.threads.some((thread) => thread._id === threadId),
      `create ${created.status}, append/load ${appended.status}/${loaded.status}, other-user read ${other.status}`);
  });
  await check('schedules: CRUD, pause/resume, run history, and preserved chat thread', async () => {
    const created = await call('POST', '/schedules', ctx.s1, {
      title: 'Verify schedule',
      prompt: 'Review a topic.',
      cronExpression: '0 21 * * *',
      timezone: 'Asia/Karachi',
    });
    const scheduleId = created.data.schedule?._id;
    const threadId = created.data.schedule?.threadId;
    if (created.status !== 201 || !scheduleId || !threadId) {
      return pass(false, `create ${created.status}`);
    }

    const edited = await call('PATCH', `/schedules/${scheduleId}`, ctx.s1, {
      title: 'Verify schedule updated',
      cronExpression: '30 20 * * 1,3',
    });
    const paused = await call('PATCH', `/schedules/${scheduleId}`, ctx.s1, { status: 'paused' });
    const resumed = await call('PATCH', `/schedules/${scheduleId}`, ctx.s1, { status: 'active' });
    const history = await call('GET', `/schedules/${scheduleId}/runs`, ctx.s1);
    const listed = await call('GET', '/schedules', ctx.s1);
    const removed = await call('DELETE', `/schedules/${scheduleId}`, ctx.s1);
    const preservedThread = await call('GET', `/ai/threads/${threadId}`, ctx.s1);
    const hiddenFromList = await call('GET', '/schedules', ctx.s1);

    return pass(
      edited.status === 200 && edited.data.schedule.title === 'Verify schedule updated'
      && edited.data.schedule.cronExpression === '30 20 * * 1,3'
      && paused.status === 200 && paused.data.schedule.status === 'paused'
      && resumed.status === 200 && resumed.data.schedule.status === 'active'
      && history.status === 200 && history.data.runs.length === 0
      && listed.data.schedules.some((schedule) => schedule._id === scheduleId)
      && removed.status === 200 && removed.data.preservedThreadId === threadId
      && preservedThread.status === 200
      && !hiddenFromList.data.schedules.some((schedule) => schedule._id === scheduleId),
      `create/edit/pause/resume/history/delete ${created.status}/${edited.status}/${paused.status}/${resumed.status}/${history.status}/${removed.status}; thread ${preservedThread.status}`,
    );
  });
  await check('AI profile: encrypted OpenRouter key, redacted response, and per-user isolation', async () => {
    const secret = 'sk-or-v1-test-key-for-verification-123456';
    const saved = await call('PUT', '/ai/profile/openrouter-key', ctx.s1, { apiKey: secret });
    const user = await User.findOne({ email: email('s1') });
    const stored = await AIProfile.findOne({ userId: user?._id })
      .select('+openRouterKeyEncrypted.ciphertext +openRouterKeyEncrypted.iv +openRouterKeyEncrypted.authTag')
      .lean();
    const ownProfile = await call('GET', '/ai/profile', ctx.s1);
    const otherProfile = await call('GET', '/ai/profile', ctx.s2);
    const openrouter = await call('PATCH', '/ai/profile', ctx.s1, { provider: 'openrouter' });
    const gemini = await call('PATCH', '/ai/profile', ctx.s1, { provider: 'gemini' });
    const removed = await call('DELETE', '/ai/profile/openrouter-key', ctx.s1);
    const responseText = JSON.stringify(saved.data) + JSON.stringify(ownProfile.data);
    return pass(saved.status === 200 && saved.data.openRouterKeyConfigured
      && stored?.openRouterKeyEncrypted?.ciphertext !== secret
      && decryptSecret(stored.openRouterKeyEncrypted) === secret
      && ownProfile.status === 200 && ownProfile.data.openRouterKeyConfigured
      && otherProfile.status === 200 && !otherProfile.data.openRouterKeyConfigured
      && openrouter.data.provider === 'openrouter' && openrouter.data.model !== 'default'
      && gemini.data.provider === 'gemini' && gemini.data.model === 'default'
      && !responseText.includes(secret)
      && removed.status === 200 && !removed.data.openRouterKeyConfigured,
      `save ${saved.status}, own/other configured ${ownProfile.data.openRouterKeyConfigured}/${otherProfile.data.openRouterKeyConfigured}, remove ${removed.status}`);
  });
  await check('AI profile: encrypts and isolates keys for multiple providers', async () => {
    const openaiKey = 'sk-test-openai-provider-key-123456789';
    const anthropicKey = 'sk-ant-test-provider-key-123456789';
    const [savedOpenAI, savedAnthropic] = await Promise.all([
      call('PUT', '/ai/profile/keys/openai', ctx.s1, { apiKey: openaiKey }),
      call('PUT', '/ai/profile/keys/anthropic', ctx.s1, { apiKey: anthropicKey }),
    ]);
    const user = await User.findOne({ email: email('s1') });
    const stored = await AIProfile.findOne({ userId: user?._id })
      .select(
        '+providerKeys.openai.ciphertext +providerKeys.openai.iv +providerKeys.openai.authTag ' +
        '+providerKeys.anthropic.ciphertext +providerKeys.anthropic.iv +providerKeys.anthropic.authTag',
      )
      .lean();
    const own = await call('GET', '/ai/profile', ctx.s1);
    const other = await call('GET', '/ai/profile', ctx.s2);
    await call('PATCH', '/ai/profile', ctx.s1, { provider: 'openai' });
    const selected = await loadUserAISettings(user?._id);
    const removed = await call('DELETE', '/ai/profile/keys/openai', ctx.s1);
    const responseText = JSON.stringify([savedOpenAI.data, savedAnthropic.data, own.data, other.data]);
    return pass(savedOpenAI.status === 200 && savedAnthropic.status === 200
      && decryptSecret(stored?.providerKeys?.openai) === openaiKey
      && decryptSecret(stored?.providerKeys?.anthropic) === anthropicKey
      && selected.provider === 'openai' && selected.apiKey === openaiKey && selected.model === 'gpt-4o-mini'
      && own.status === 200 && own.data.configuredProviders.includes('openai') && own.data.configuredProviders.includes('anthropic')
      && other.status === 200 && !other.data.configuredProviders.includes('openai')
      && !responseText.includes(openaiKey) && !responseText.includes(anthropicKey)
      && removed.status === 200 && !removed.data.configuredProviders.includes('openai'),
      `save openai/anthropic ${savedOpenAI.status}/${savedAnthropic.status}, remove ${removed.status}`);
  });
  await check('AI profile: custom endpoints require HTTPS and reject embedded credentials', async () => {
    const insecure = await call('PATCH', '/ai/profile', ctx.s1, { provider: 'custom', customBaseUrl: 'http://example.com/v1' });
    const embeddedCredentials = await call('PATCH', '/ai/profile', ctx.s1, { provider: 'custom', customBaseUrl: 'https://user:pass@api.example.com/v1' });
    const valid = await call('PATCH', '/ai/profile', ctx.s1, { provider: 'custom', customBaseUrl: 'https://api.example.com/v1', model: 'test-model' });
    await call('PATCH', '/ai/profile', ctx.s1, { provider: 'gemini' });
    return pass(insecure.status === 400 && embeddedCredentials.status === 400 && valid.status === 200
      && valid.data.provider === 'custom' && valid.data.customBaseUrl === 'https://api.example.com/v1',
      `insecure/credentials/valid ${insecure.status}/${embeddedCredentials.status}/${valid.status}`);
  });
  await check('AI BYOK: chat and quiz requests explain when the selected provider key is missing', async () => {
    const [chat, quiz] = await Promise.all([
      call('POST', '/ai/chat', ctx.s1, {
        message: 'Hello',
        contextView: { type: 'general', id: '/' },
      }),
      call('POST', '/quizzes/generate', ctx.s1, {
        sourceType: 'prompt',
        prompt: 'photosynthesis',
        difficulty: 'easy',
        numQuestions: 3,
      }),
    ]);
    return pass(chat.status === 400 && chat.data.code === 'AI_KEY_REQUIRED'
      && quiz.status === 400 && quiz.data.code === 'AI_KEY_REQUIRED',
      `chat ${chat.status}/${chat.data.code}, quiz ${quiz.status}/${quiz.data.code}`);
  });
  await check('chat quiz skill: requires a topic and question count before creation', async () => {
    const [missingTopic, missingCount, completeWithoutKey] = await Promise.all([
      call('POST', '/quizzes/assistant', ctx.s1, { numQuestions: 3 }),
      call('POST', '/quizzes/assistant', ctx.s1, { topic: 'photosynthesis' }),
      call('POST', '/quizzes/assistant', ctx.s1, { topic: 'photosynthesis', numQuestions: 3 }),
    ]);
    return pass(missingTopic.status === 400 && missingTopic.data.code === 'VALIDATION_ERROR'
      && missingCount.status === 400 && missingCount.data.code === 'VALIDATION_ERROR'
      && completeWithoutKey.status === 400 && completeWithoutKey.data.code === 'AI_KEY_REQUIRED',
      `missing topic/count ${missingTopic.status}/${missingCount.status}; complete request ${completeWithoutKey.status}/${completeWithoutKey.data.code}`);
  });
  await check('auth: validation and injection ({"email":{"$gt":""}} -> 400, bad email -> 400)', async () => {
    const inj = await call('POST', '/auth/login', null, { email: { $gt: '' }, password: 'x' });
    const bad = await call('POST', '/auth/register', null, { name: 'x', email: 'nope', password: PASSWORD, role: 'Student' });
    return pass(inj.status === 400 && !inj.data.accessToken && bad.status === 400 && bad.data.code === 'VALIDATION_ERROR', `injection ${inj.status}, bad email ${bad.status} ${bad.data.code}`);
  });

  // ----- courses, catalogue, enrolment
  await check('courses: teacher creates a sold course and a free course', async () => {
    const [paid, free] = await Promise.all([
      call('POST', '/courses', ctx.teacher, { title: `Verify Paid ${stamp}`, description: 'sold in the marketplace' }),
      call('POST', '/courses', ctx.teacher, { title: `Verify Free ${stamp}` }),
    ]);
    ctx.paid = paid.data.course?._id;
    ctx.free = free.data.course?._id;
    // No product-create endpoint exists, so products go straight into the verify database.
    ctx.accessProduct = await Product.create({ title: `Verify access ${stamp}`, type: 'course-access', priceCents: 1500, courseAccessGranted: ctx.paid });
    ctx.book = await Product.create({ title: `Verify book ${stamp}`, type: 'textbook', priceCents: 500, downloadFile: SAMPLE_FILE });
    return pass(paid.status === 201 && free.status === 201, `paid ${paid.status}, free ${free.status}`);
  });
  await check('catalogue: sold vs free and isEnrolled flags; teachers get 403', async () => {
    const c = await call('GET', '/courses/catalog', ctx.s1);
    const t = await call('GET', '/courses/catalog', ctx.teacher);
    const paid = c.data.courses?.find((x) => x._id === ctx.paid);
    const free = c.data.courses?.find((x) => x._id === ctx.free);
    return pass(c.status === 200 && paid?.sold && paid.productId === ctx.accessProduct._id.toString() && paid.priceCents === 1500 && !paid.isEnrolled
      && free && !free.sold && !free.isEnrolled && t.status === 403, `paid ${short(paid)} | teacher ${t.status}`);
  });
  await check('enrolment: free course -> 200 (two students); sold course -> 403 PURCHASE_REQUIRED', async () => {
    const a = await call('POST', `/courses/${ctx.free}/enroll`, ctx.s1);
    const b = await call('POST', `/courses/${ctx.free}/enroll`, ctx.s2);
    const c = await call('POST', `/courses/${ctx.paid}/enroll`, ctx.s1);
    return pass(a.status === 200 && b.status === 200 && c.status === 403 && c.data.code === 'PURCHASE_REQUIRED', `free ${a.status}/${b.status}, sold ${c.status} ${c.data.code}`);
  });
  await check('course access: enrolled 200 (no student list), outsider/other teacher 403, bad id 400, unknown 404', async () => {
    const s = await call('GET', `/courses/${ctx.free}`, ctx.s1);
    const o = await call('GET', `/courses/${ctx.free}`, ctx.outsider);
    const t2 = await call('GET', `/courses/${ctx.free}`, ctx.teacher2);
    const bad = await call('GET', '/courses/not-an-id', ctx.s1);
    const unknown = await call('GET', `/courses/${new mongoose.Types.ObjectId()}`, ctx.teacher);
    return pass(s.status === 200 && s.data.course.enrolledStudents === undefined && o.status === 403 && t2.status === 403 && bad.status === 400 && unknown.status === 404,
      `enrolled ${s.status}, outsider ${o.status}, other teacher ${t2.status}, bad id ${bad.status}, unknown ${unknown.status}`);
  });
  await check('assignments: teacher creates; only course members can list and open details', async () => {
    const created = await call('POST', `/courses/${ctx.free}/assignments`, ctx.teacher, {
      title: 'Verify assignment',
      instructions: 'Submit a short written response for this test.',
    });
    ctx.assignment = created.data.assignment?._id;
    const second = await call('POST', `/courses/${ctx.free}/assignments`, ctx.teacher2, {
      title: 'Not allowed',
      instructions: 'This must not be created.',
    });
    const list = await call('GET', `/courses/${ctx.free}/assignments`, ctx.s1);
    const outsider = await call('GET', `/courses/${ctx.free}/assignments`, ctx.outsider);
    const detail = await call('GET', `/assignments/${ctx.assignment}`, ctx.s1);
    const privateDetail = await call('GET', `/assignments/${ctx.assignment}`, ctx.outsider);
    return pass(created.status === 201 && second.status === 403 && list.status === 200
      && list.data.assignments.some((item) => item._id === ctx.assignment) && outsider.status === 403
      && detail.status === 200 && privateDetail.status === 403,
      `create ${created.status}, other teacher ${second.status}, enrolled list/detail ${list.status}/${detail.status}, outsider ${outsider.status}/${privateDetail.status}`);
  });
  await check('assignments: student submits text; teacher sees submissions; review is teacher-only and assignment-scoped', async () => {
    const text = 'The quick brown fox jumps over the lazy dog while students carefully review this paragraph and discuss each important detail in class today.';
    const first = await call('POST', `/assignments/${ctx.assignment}/submissions`, ctx.s1, { content: text });
    const second = await call('POST', `/assignments/${ctx.assignment}/submissions`, ctx.s2, { content: text });
    const otherAssignment = await call('POST', `/courses/${ctx.free}/assignments`, ctx.teacher, {
      title: 'Another verify assignment',
      instructions: 'This is a separate assignment for scope testing.',
    });
    const outsideScope = await call('POST', `/assignments/${otherAssignment.data.assignment?._id}/submissions`, ctx.s2, { content: text });
    const own = await call('GET', `/assignments/${ctx.assignment}`, ctx.s1);
    const teacherView = await call('GET', `/assignments/${ctx.assignment}`, ctx.teacher);
    const otherTeacher = await call('GET', `/assignments/${ctx.assignment}`, ctx.teacher2);
    const studentReview = await call('POST', `/assignments/${ctx.assignment}/submissions/${first.data.submission?._id}/review`, ctx.s1);
    const forbiddenReview = await call('POST', `/assignments/${ctx.assignment}/submissions/${first.data.submission?._id}/review`, ctx.teacher2);
    const review = await call('POST', `/assignments/${ctx.assignment}/submissions/${first.data.submission?._id}/review`, ctx.teacher, undefined, { timeoutMs: 300000 });
    const reviewed = review.data.submission;
    const redacted = own.data.submission && !('aiReview' in own.data.submission) && !('similarityReview' in own.data.submission);
    return pass(first.status === 201 && second.status === 201 && outsideScope.status === 201
      && own.status === 200 && redacted && teacherView.status === 200 && teacherView.data.submissions.length === 2
      && otherTeacher.status === 403 && studentReview.status === 403 && forbiddenReview.status === 403
      && review.status === 200 && reviewed?.similarityReview?.comparedCount === 1
      && reviewed.similarityReview.overlapPercent === 100
      && ['complete', 'unavailable'].includes(reviewed.aiReview?.status),
      `submit ${first.status}/${second.status}, other assignment ${outsideScope.status}, reports hidden ${redacted}, teacher submissions ${teacherView.data.submissions?.length}, non-owner ${otherTeacher.status}, student/other-teacher review ${studentReview.status}/${forbiddenReview.status}, review ${review.status} (compared ${reviewed?.similarityReview?.comparedCount}, overlap ${reviewed?.similarityReview?.overlapPercent}%, AI ${reviewed?.aiReview?.status})`);
  });
  await check('mass assignment: PATCH course ignores teacherId / enrolledStudents', async () => {
    const r = await call('PATCH', `/courses/${ctx.free}`, ctx.teacher, { description: 'updated', teacherId: new mongoose.Types.ObjectId().toString(), enrolledStudents: [] });
    const owner = await call('GET', `/courses/${ctx.free}`, ctx.teacher);
    return pass(r.status === 200 && owner.data.course.description === 'updated' && owner.data.course.enrolledStudents.length === 2, `PATCH ${r.status}, students still ${owner.data.course?.enrolledStudents?.length}`);
  });

  // ----- lectures
  await check('lectures: owner creates; enrolled reads; outsider 403; other teacher cannot edit/delete; owner edits (courseId ignored) and deletes', async () => {
    const c = await call('POST', `/courses/${ctx.free}/lectures`, ctx.teacher, { title: 'Verify lecture', type: 'richtext', richTextBody: 'hello' });
    const id = c.data.lecture?._id;
    const list = await call('GET', `/courses/${ctx.free}/lectures`, ctx.s1);
    const one = await call('GET', `/lectures/${id}`, ctx.outsider);
    const p2 = await call('PATCH', `/lectures/${id}`, ctx.teacher2, { title: 'x' });
    const d2 = await call('DELETE', `/lectures/${id}`, ctx.teacher2);
    const p = await call('PATCH', `/lectures/${id}`, ctx.teacher, { title: 'Verify lecture 2', courseId: ctx.paid });
    const d = await call('DELETE', `/lectures/${id}`, ctx.teacher);
    return pass(c.status === 201 && list.status === 200 && list.data.lectures.length === 1 && one.status === 403 && p2.status === 403 && d2.status === 403
      && p.status === 200 && p.data.lecture.courseId === ctx.free && d.status === 200,
      `create ${c.status}, list ${list.status}, outsider ${one.status}, other PATCH/DELETE ${p2.status}/${d2.status}, owner PATCH ${p.status} (course kept), DELETE ${d.status}`);
  });

  // ----- attendance
  await check('attendance: open, student gets session without the code, check-in, wrong code 400, outsider 403', async () => {
    const open = await call('POST', `/courses/${ctx.free}/attendance/open`, ctx.teacher, { durationMinutes: 5 });
    ctx.session = open.data.attendance;
    const active = await call('GET', `/courses/${ctx.free}/attendance/active`, ctx.s1);
    const ok = await call('POST', `/attendance/${ctx.session._id}/checkin`, ctx.s1, { sessionCode: ctx.session.sessionCode });
    const wrong = await call('POST', `/attendance/${ctx.session._id}/checkin`, ctx.s2, { sessionCode: ctx.session.sessionCode === '0000' ? '1111' : '0000' });
    const out = await call('POST', `/attendance/${ctx.session._id}/checkin`, ctx.outsider, { sessionCode: ctx.session.sessionCode });
    return pass(open.status === 201 && active.status === 200 && !JSON.stringify(active.data).includes('sessionCode') && ok.status === 200 && wrong.status === 400 && out.status === 403,
      `open ${open.status}, active ${active.status}, check-in ${ok.status}, wrong ${wrong.status}, outsider ${out.status}`);
  });
  await check('attendance: check-in after expiry -> 400', async () => {
    await Attendance.updateOne({ _id: ctx.session._id }, { $set: { sessionExpiresAt: new Date(Date.now() - 1000) } });
    const late = await call('POST', `/attendance/${ctx.session._id}/checkin`, ctx.s2, { sessionCode: ctx.session.sessionCode });
    return pass(late.status === 400 && /expired/i.test(late.data.error), `${late.status} ${late.data.error}`);
  });
  await check('attendance with geofence: inside -> 200, outside -> 403, no location -> 400', async () => {
    const centre = { centerLat: 24.8607, centerLng: 67.0011 };
    const open = await call('POST', `/courses/${ctx.free}/attendance/open`, ctx.teacher, { durationMinutes: 5, geoFence: { enabled: true, ...centre, radiusMeters: 100 } });
    const s = open.data.attendance;
    const inside = await call('POST', `/attendance/${s._id}/checkin`, ctx.s1, { sessionCode: s.sessionCode, lat: centre.centerLat + 0.0003, lng: centre.centerLng });
    const outside = await call('POST', `/attendance/${s._id}/checkin`, ctx.s2, { sessionCode: s.sessionCode, lat: centre.centerLat + 0.009, lng: centre.centerLng });
    const noLoc = await call('POST', `/attendance/${s._id}/checkin`, ctx.s2, { sessionCode: s.sessionCode });
    return pass(inside.status === 200 && outside.status === 403 && outside.data.code === 'OUTSIDE_GEOFENCE' && noLoc.status === 400,
      `inside ${inside.status}, outside ${outside.status}, no location ${noLoc.status}`);
  });
  await check('roster and attendance history (owner): numbers; other teacher 403', async () => {
    const roster = await call('GET', `/courses/${ctx.free}/roster`, ctx.teacher);
    const hist = await call('GET', `/courses/${ctx.free}/attendance`, ctx.teacher);
    const other = await call('GET', `/courses/${ctx.free}/roster`, ctx.teacher2);
    const byName = Object.fromEntries((roster.data.students || []).map((s) => [s.name, s.attendancePercent]));
    return pass(roster.status === 200 && roster.data.totalSessions === 2 && byName['Verify s1'] === 100 && byName['Verify s2'] === 0
      && hist.status === 200 && hist.data.records.length === 2 && hist.data.records.every((r) => r.checkedInCount === 1) && other.status === 403,
      `attendance % ${short(byName)}, sessions ${hist.data.records?.length}, other teacher ${other.status}`);
  });

  // ----- teacher-led quiz
  await check('quiz: manual create validates (3 options -> 400) and creates a teacher-led quiz with a code', async () => {
    const bad = await call('POST', '/quizzes', ctx.teacher, { title: 'x', courseId: ctx.free, questions: [{ questionText: 'q', options: ['a', 'b', 'c'], correctOptionIndex: 0 }] });
    const ok = await call('POST', '/quizzes', ctx.teacher, { title: 'Verify quiz', courseId: ctx.free, mode: 'peer-to-peer', questions: [
      { questionText: '2+2?', options: ['3', '4', '5', '6'], correctOptionIndex: 1 },
      { questionText: '3+3?', options: ['6', '7', '8', '9'], correctOptionIndex: 0 },
    ] });
    ctx.quiz = ok.data.quiz;
    return pass(bad.status === 400 && ok.status === 201 && ctx.quiz.mode === 'teacher-led' && /^\d{6}$/.test(ctx.quiz.accessCode), `bad ${bad.status}, create ${ok.status} mode ${ctx.quiz?.mode}`);
  });
  await check('quiz: not live -> submit 403; student view hides answers', async () => {
    const sub = await call('POST', `/quizzes/${ctx.quiz._id}/submit`, ctx.s1, { answers: [] });
    const view = await call('GET', `/quizzes/${ctx.quiz._id}`, ctx.s1);
    return pass(sub.status === 403 && view.status === 200 && !JSON.stringify(view.data).includes('correctOptionIndex'), `submit ${sub.status}, view ${view.status}`);
  });
  await check('quiz: go live, outsider join 403, student joins by code', async () => {
    const live = await call('POST', `/quizzes/${ctx.quiz._id}/go-live`, ctx.teacher);
    const out = await call('POST', '/quizzes/join', ctx.outsider, { accessCode: ctx.quiz.accessCode });
    const join = await call('POST', '/quizzes/join', ctx.s1, { accessCode: ctx.quiz.accessCode });
    return pass(live.status === 200 && out.status === 403 && join.status === 200 && join.data.quizId === ctx.quiz._id, `go-live ${live.status}, outsider ${out.status}, join ${join.status}`);
  });
  await check('quiz: submit -> score, streak and study minutes (125 s -> +2)', async () => {
    const r = await call('POST', `/quizzes/${ctx.quiz._id}/submit`, ctx.s1, { answers: [{ questionIndex: 0, selectedOptionIndex: 1 }, { questionIndex: 1, selectedOptionIndex: 2 }], durationSeconds: 125 });
    const r2 = await call('POST', `/quizzes/${ctx.quiz._id}/submit`, ctx.s2, { answers: [{ questionIndex: 0, selectedOptionIndex: 1 }, { questionIndex: 1, selectedOptionIndex: 0 }], durationSeconds: 999999 });
    return pass(r.status === 200 && r.data.score === 50 && r.data.streak === 1 && r.data.studyMinutesAdded === 2 && r2.status === 200 && r2.data.score === 100 && r2.data.studyMinutesAdded === 180,
      `s1 ${r.status} score ${r.data.score} streak ${r.data.streak} +${r.data.studyMinutesAdded} min | s2 score ${r2.data.score} +${r2.data.studyMinutesAdded} min (clamped)`);
  });
  await check('quiz: duplicate submission -> 409; after submitting the student sees answers', async () => {
    const dup = await call('POST', `/quizzes/${ctx.quiz._id}/submit`, ctx.s1, { answers: [] });
    const view = await call('GET', `/quizzes/${ctx.quiz._id}`, ctx.s1);
    return pass(dup.status === 409 && view.data.quiz?.questions.every((q) => Number.isInteger(q.correctOptionIndex)), `duplicate ${dup.status}, answers visible ${view.data.submitted}`);
  });
  await check('quiz: other teacher cannot end; creator ends (isLive false)', async () => {
    const other = await call('POST', `/quizzes/${ctx.quiz._id}/end`, ctx.teacher2);
    const end = await call('POST', `/quizzes/${ctx.quiz._id}/end`, ctx.teacher);
    return pass(other.status === 403 && end.status === 200 && end.data.quiz.isLive === false, `other ${other.status}, end ${end.status}`);
  });
  await check('quiz: results summary (count 2, average 75); students and outsiders 403', async () => {
    const r = await call('GET', `/quizzes/${ctx.quiz._id}/results`, ctx.teacher);
    const s = await call('GET', `/quizzes/${ctx.quiz._id}/results`, ctx.s1);
    const o = await call('GET', `/quizzes/${ctx.quiz._id}/results`, ctx.outsider);
    return pass(r.status === 200 && r.data.summary.count === 2 && r.data.summary.averageScore === 75 && r.data.submissions[0].score === 100 && s.status === 403 && o.status === 403,
      `summary ${short(r.data.summary)}, student ${s.status}, outsider ${o.status}`);
  });
  await check('gradebook: manual override by owner shows as "manual-override" for the student; other teacher 403', async () => {
    const gb = await call('GET', `/courses/${ctx.free}/gradebook`, ctx.teacher);
    const entry = gb.data.entries?.find((e) => e.studentId?.name === 'Verify s1');
    const other = await call('PATCH', `/gradebook/${entry?._id}`, ctx.teacher2, { score: 10 });
    const ov = await call('PATCH', `/gradebook/${entry?._id}`, ctx.teacher, { score: 90 });
    const mine = await call('GET', `/courses/${ctx.free}/gradebook/me`, ctx.s1);
    const bad = await call('PATCH', `/gradebook/${entry?._id}`, ctx.teacher, { score: 150 });
    return pass(gb.status === 200 && gb.data.entries.length === 2 && other.status === 403 && ov.status === 200 && mine.data.entries[0].score === 90 && mine.data.entries[0].source === 'manual-override' && bad.status === 400,
      `entries ${gb.data.entries?.length}, other teacher ${other.status}, override ${ov.status}, student sees ${mine.data.entries?.[0]?.score}% ${mine.data.entries?.[0]?.source}, score 150 -> ${bad.status}`);
  });
  await check('leaderboard: course scope has only the course\'s students; outsider 403; no emails', async () => {
    const lb = await call('GET', `/leaderboard?scope=course&courseId=${ctx.free}`, ctx.s1);
    const out = await call('GET', `/leaderboard?scope=course&courseId=${ctx.free}`, ctx.outsider);
    const names = lb.data.entries?.map((e) => `${e.user?.name} ${e.totalScore}`);
    return pass(lb.status === 200 && JSON.stringify(names) === JSON.stringify(['Verify s2 100', 'Verify s1 50']) && !JSON.stringify(lb.data).includes('@') && out.status === 403,
      `${short(names)}, outsider ${out.status}`);
  });

  // ----- AI generation (requires a user BYOK) + peer-to-peer quiz
  const aiUp = await fetch(`${AI_URL}/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok).catch(() => false);
  await check('AI: generate a practice quiz using the user provider key', async () => {
    if (!aiUp) return skip('AI engine is not running');
    const profile = await call('GET', '/ai/profile', ctx.s1);
    if (!profile.data.configuredProviders?.includes(profile.data.provider)) return skip('test account has no key configured for its selected provider');
    const t0 = Date.now();
    const r = await call('POST', '/quizzes/generate', ctx.s1, { sourceType: 'prompt', prompt: 'photosynthesis', difficulty: 'easy', numQuestions: 3 }, { timeoutMs: 300000 });
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    if (r.status === 400 && r.data.code === 'AI_KEY_REQUIRED') return skip('test account has no provider key configured');
    if (r.status === 503 && ['AI_BUSY', 'AI_ENGINE_DOWN'].includes(r.data.code)) return skip(`${r.data.code} after ${secs}s (provider busy or quota used up)`);
    ctx.peer = r.data.quiz;
    return pass(r.status === 201 && ctx.peer.questions.length === 3 && ctx.peer.mode === 'peer-to-peer', `HTTP ${r.status} in ${secs}s, model ${ctx.peer?.aiModel}`);
  });
  await check('AI: URL source blocks private addresses (http://127.0.0.1 -> 422 INVALID_URL)', async () => {
    if (!aiUp) return skip('AI engine is not running');
    await call('PUT', '/ai/profile/keys/gemini', ctx.s1, { apiKey: 'test-gemini-provider-key-123456' });
    const r = await call('POST', '/quizzes/generate', ctx.s1, { sourceType: 'url', url: 'http://127.0.0.1', numQuestions: 3 });
    await call('DELETE', '/ai/profile/keys/gemini', ctx.s1);
    return pass(r.status === 422 && r.data.code === 'INVALID_URL', `${r.status} ${r.data.code}`);
  });
  if (!ctx.peer) {
    // AI unavailable: create the practice quiz directly so the sharing checks still run.
    const s1 = await User.findOne({ email: email('s1') });
    ctx.peer = (await Quiz.create({ title: 'Verify practice quiz', creatorId: s1._id, creatorRole: 'Student', mode: 'peer-to-peer', sourceType: 'manual',
      questions: [{ questionText: 'Plants make food by...', options: ['photosynthesis', 'osmosis', 'erosion', 'fusion'], correctOptionIndex: 0 }] })).toObject();
    ctx.peer._id = ctx.peer._id.toString();
  }
  await check('peer-to-peer: share validates emails and returns a link (no email sent)', async () => {
    const bad = await call('POST', `/quizzes/${ctx.peer._id}/share`, ctx.s1, { emails: ['not-an-email'] });
    const ok = await call('POST', `/quizzes/${ctx.peer._id}/share`, ctx.s1, { emails: [email('s2').toUpperCase(), email('s2')] });
    return pass(bad.status === 400 && ok.status === 200 && ok.data.sharedWith.length === 1 && /\/quiz\/[0-9a-f]{24}\/take$/.test(ok.data.shareLink) && ok.data.emailSent === false,
      `invalid ${bad.status}, share ${ok.status} ${short(ok.data.sharedWith)} emailSent ${ok.data.emailSent}`);
  });
  await check('peer-to-peer: invited student sees, takes and submits it; others get 403', async () => {
    const list = await call('GET', '/quizzes/shared-with-me', ctx.s2);
    const view = await call('GET', `/quizzes/${ctx.peer._id}`, ctx.s2);
    const sub = await call('POST', `/quizzes/${ctx.peer._id}/submit`, ctx.s2, { answers: [] });
    const outView = await call('GET', `/quizzes/${ctx.peer._id}`, ctx.outsider);
    const outSub = await call('POST', `/quizzes/${ctx.peer._id}/submit`, ctx.outsider, { answers: [] });
    const tList = await call('GET', '/quizzes/shared-with-me', ctx.teacher);
    return pass(list.data.quizzes?.some((q) => q._id === ctx.peer._id) && view.status === 200 && !JSON.stringify(view.data).includes('correctOptionIndex')
      && sub.status === 200 && outView.status === 403 && outSub.status === 403 && !tList.data.quizzes?.some((q) => q._id === ctx.peer._id),
      `listed ${list.data.quizzes?.length}, view ${view.status}, submit ${sub.status}, outsider ${outView.status}/${outSub.status}`);
  });

  // ----- payments (demo mode) and downloads
  await check('demo checkout: buyer completes; second complete changes nothing; another user 403; course access granted', async () => {
    const co = await call('POST', '/payments/checkout-session', ctx.s2, { productId: ctx.accessProduct._id.toString() });
    const sid = co.data.checkoutUrl?.split('/').pop();
    const other = await call('POST', `/payments/demo/${sid}/complete`, ctx.s1);
    const first = await call('POST', `/payments/demo/${sid}/complete`, ctx.s2);
    const second = await call('POST', `/payments/demo/${sid}/complete`, ctx.s2);
    const rows = await PurchaseLedger.find({ stripeCheckoutSessionId: sid });
    const course = await call('GET', `/courses/${ctx.paid}`, ctx.s2);
    return pass(co.data.demo === true && other.status === 403 && first.data.alreadyCompleted === false && second.data.alreadyCompleted === true
      && rows.length === 1 && rows[0].status === 'completed' && course.status === 200,
      `checkout ${co.status} demo=${co.data.demo}, other ${other.status}, complete ${first.status}/${second.status} (already ${second.data.alreadyCompleted}), ledger ${rows.length}x ${rows[0]?.status}, course ${course.status}`);
  });
  await check('download: buyer gets the PDF; non-buyer 403; logged out 401', async () => {
    const co = await call('POST', '/payments/checkout-session', ctx.s2, { productId: ctx.book._id.toString() });
    await call('POST', `/payments/demo/${co.data.checkoutUrl.split('/').pop()}/complete`, ctx.s2);
    const dl = await call('GET', `/marketplace/products/${ctx.book._id}/download`, ctx.s2, undefined, { raw: true });
    const other = await call('GET', `/marketplace/products/${ctx.book._id}/download`, ctx.s1);
    const anon = await call('GET', `/marketplace/products/${ctx.book._id}/download`);
    const same = dl.data.equals(fs.readFileSync(path.join(SERVER_DIR, 'storage', 'products', SAMPLE_FILE)));
    return pass(dl.status === 200 && same && other.status === 403 && anon.status === 401, `buyer ${dl.status} (${dl.data.length} bytes, identical ${same}), non-buyer ${other.status}, anon ${anon.status}`);
  });

  // ----- general hardening
  await check('hardening: helmet headers, JSON over 1 MB -> 413, validation errors use VALIDATION_ERROR', async () => {
    const h = await call('GET', '/health');
    const big = await call('POST', '/courses', ctx.teacher, JSON.stringify({ title: 'x', description: 'a'.repeat(1.2 * 1024 * 1024) }));
    const v = await Promise.all([
      call('POST', '/quizzes/join', ctx.s1, { accessCode: '12' }),
      call('GET', '/leaderboard?scope=course', ctx.s1),
      call('POST', '/payments/checkout-session', ctx.s1, { productId: 'x' }),
      call('POST', `/courses/${ctx.free}/attendance/open`, ctx.teacher, { durationMinutes: 999 }),
    ]);
    return pass(h.headers.get('x-content-type-options') === 'nosniff' && !h.headers.get('x-powered-by') && big.status === 413 && v.every((r) => r.status === 400 && r.data.code === 'VALIDATION_ERROR'),
      `nosniff ${h.headers.get('x-content-type-options')}, 1.2 MB -> ${big.status}, validation ${v.map((r) => r.status).join('/')}`);
  });
}

// ---------------------------------------------------------------------------- main

(async () => {
  if (process.env.NODE_ENV === 'production') { console.error('Refusing to run: NODE_ENV is "production".'); process.exit(1); }
  if (!process.env.MONGODB_URI) { console.error('MONGODB_URI is not set in server/.env'); process.exit(1); }
  const mainDb = databaseName(process.env.MONGODB_URI);
  if (VERIFY_DB === 'edupulse' || VERIFY_DB === mainDb) {
    console.error(`Refusing to run: the verify database "${VERIFY_DB}" must not be the main database ("${mainDb}").`);
    process.exit(1);
  }
  const uri = withDatabase(process.env.MONGODB_URI, VERIFY_DB);
  console.log(`EduPulse verification — database "${VERIFY_DB}" (main database "${mainDb}" is not touched), test server on port ${PORT}\n`);

  dns.setServers(['8.8.8.8', '8.8.4.4']);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  await dropVerifyDatabase(); // leftovers from an interrupted run
  await Promise.all([User.init(), Quiz.init(), QuizSubmission.init(), PurchaseLedger.init()]); // unique indexes (409 / duplicates)

  const server = startServer(uri);
  let exitCode = 1;
  try {
    await server.ready;
    await runChecks();
  } catch (err) {
    results.push({ name: 'setup', result: 'FAIL', detail: err.message });
    console.error(`\nSetup failed: ${err.message}\n--- test server log ---\n${server.getLog().slice(-2000)}`);
  } finally {
    server.child.kill();
    await dropVerifyDatabase().catch((e) => console.error(`cleanup: could not empty "${VERIFY_DB}": ${e.message}`));
    await mongoose.disconnect();
    const count = (r) => results.filter((x) => x.result === r).length;
    console.log('\n' + '-'.repeat(60));
    console.table(results.map(({ name, result }) => ({ result, check: name })));
    console.log(`${count('PASS')} passed, ${count('SKIPPED')} skipped, ${count('FAIL')} failed (${results.length} checks). Test data removed.`);
    exitCode = count('FAIL') ? 1 : 0;
    process.exit(exitCode);
  }
})();
