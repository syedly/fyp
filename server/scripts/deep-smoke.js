/**
 * Deep live smoke against running Feham stack (API :5000 + AI :8000).
 * Covers teacher/student journeys beyond verify-all's isolated DB.
 */
require('dotenv').config();
const mongoose = require('mongoose');

const BASE = process.env.SMOKE_BASE || 'http://localhost:5000/api';
const AI = process.env.AI_ENGINE_URL || 'http://localhost:8000';
const stamp = Date.now();
const PASS = 'SmokePass1!';
const email = (w) => `deep-${w}-${stamp}@feham.test`;
let fails = 0;
const results = [];

function ok(name, cond, detail = '') {
  results.push({ name, pass: !!cond, detail: String(detail).slice(0, 180) });
  if (cond) console.log('PASS', name, detail);
  else {
    console.log('FAIL', name, detail);
    fails += 1;
  }
}

async function call(method, path, token, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const opts = { method, headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(BASE + path, opts);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  return { status: res.status, data };
}

async function main() {
  const health = await fetch(`${BASE.replace(/\/api$/, '')}/api/health`).then((r) => r.json()).catch((e) => ({ error: e.message }));
  ok('API health', health.status === 'ok', JSON.stringify(health));
  const aiH = await fetch(`${AI}/health`).then((r) => r.json()).catch((e) => ({ error: e.message }));
  ok('AI health', aiH.status === 'ok', JSON.stringify(aiH));

  const tReg = await call('POST', '/auth/register', null, {
    name: 'Deep Teacher', email: email('t'), password: PASS, role: 'Teacher',
  });
  ok('register teacher', tReg.status === 201, tReg.status);
  const tToken = tReg.data?.accessToken;

  const sReg = await call('POST', '/auth/register', null, {
    name: 'Deep Student', email: email('s'), password: PASS, role: 'Student',
  });
  ok('register student', sReg.status === 201, sReg.status);
  const sToken = sReg.data?.accessToken;

  // Mongo persistence
  await mongoose.connect(process.env.MONGODB_URI);
  const u = await mongoose.connection.db.collection('users').findOne({ email: email('t') });
  ok('mongo teacher saved', !!u && u.role === 'Teacher' && !!u.passwordHash, u?.email);

  const free = await call('POST', '/courses', tToken, { title: `Deep Free ${stamp}`, description: 'deep smoke free' });
  const paid = await call('POST', '/courses', tToken, { title: `Deep Paid ${stamp}`, description: 'deep smoke paid' });
  ok('create courses', free.status === 201 && paid.status === 201, `${free.status}/${paid.status}`);
  const freeId = free.data?.course?._id;
  const paidId = paid.data?.course?._id;

  const Product = require('../src/models/Product');
  await Product.create({
    title: `Deep access ${stamp}`, type: 'course-access', priceCents: 999, courseAccessGranted: paidId,
  });

  const lec = await call('POST', `/courses/${freeId}/lectures`, tToken, {
    title: 'Deep lecture', type: 'richtext', richTextBody: 'Deep smoke lecture body',
  });
  ok('create lecture', lec.status === 201, lec.status);

  const enr = await call('POST', `/courses/${freeId}/enroll`, sToken);
  const block = await call('POST', `/courses/${paidId}/enroll`, sToken);
  ok('enrol free', enr.status === 200, enr.status);
  ok('paid blocked', block.status === 403 && block.data?.code === 'PURCHASE_REQUIRED', `${block.status} ${block.data?.code}`);

  const catalog = await call('GET', '/courses/catalog', sToken);
  ok('student catalog', catalog.status === 200 && (catalog.data?.courses?.length || 0) >= 1, catalog.status);

  const quiz = await call('POST', '/quizzes', tToken, {
    title: 'Deep Manual',
    courseId: freeId,
    questions: [{
      questionText: 'Capital of Pakistan?',
      options: ['Karachi', 'Islamabad', 'Lahore', 'Peshawar'],
      correctOptionIndex: 1,
    }],
  });
  ok('manual quiz', quiz.status === 201, quiz.status);
  const quizId = quiz.data?.quiz?._id;
  const code = quiz.data?.quiz?.accessCode;

  await call('POST', `/quizzes/${quizId}/go-live`, tToken);
  const join = await call('POST', '/quizzes/join', sToken, { accessCode: code });
  ok('join live quiz', join.status === 200, join.status);
  const sub = await call('POST', `/quizzes/${quizId}/submit`, sToken, {
    answers: [{ questionIndex: 0, selectedOptionIndex: 1 }], durationSeconds: 40,
  });
  ok('submit quiz', sub.status === 200 && Number(sub.data?.score) === 100, `score=${sub.data?.score}`);

  const ai = await call('POST', '/quizzes/generate', tToken, {
    sourceType: 'prompt', prompt: 'addition for grade 3', numQuestions: 2, difficulty: 'easy', courseId: freeId,
  });
  ok('AI quiz generate', ai.status === 201 && (ai.data?.quiz?.questions?.length || 0) === 2,
    `${ai.status} model=${ai.data?.quiz?.aiModel} n=${ai.data?.quiz?.questions?.length}`);

  // Chatbot via AI engine
  const chat = await fetch(`${AI}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sToken}` },
    body: JSON.stringify({
      message: 'Explain photosynthesis in one short sentence.',
      contextView: { type: 'page', id: '/dashboard' },
      isActiveTest: false,
      history: [],
    }),
  });
  const chatText = await chat.text();
  ok('AI chatbot stream', chat.status === 200 && chatText.includes('data:'), `status=${chat.status} bytes=${chatText.length}`);

  const open = await call('POST', `/courses/${freeId}/attendance/open`, tToken, { durationMinutes: 10 });
  ok('attendance open', open.status === 201, open.status);
  const session = open.data?.attendance;
  const checkin = await call('POST', `/attendance/${session._id}/checkin`, sToken, { sessionCode: session.sessionCode });
  ok('attendance checkin', checkin.status === 200, checkin.status);

  const gb = await call('GET', `/courses/${freeId}/gradebook`, tToken);
  ok('teacher gradebook', gb.status === 200, gb.status);
  const meGb = await call('GET', `/courses/${freeId}/gradebook/me`, sToken);
  ok('student gradebook', meGb.status === 200, meGb.status);

  const lb = await call('GET', `/leaderboard?scope=course&courseId=${freeId}`, sToken);
  ok('leaderboard', lb.status === 200, lb.status);

  const products = await call('GET', '/marketplace/products', sToken);
  ok('marketplace list', products.status === 200, products.status);

  const mine = await call('GET', '/quizzes/mine', tToken);
  ok('teacher quizzes', mine.status === 200 && (mine.data?.quizzes?.length || 0) >= 2, `count=${mine.data?.quizzes?.length}`);

  const me = await call('GET', '/auth/me', tToken);
  ok('auth me', me.status === 200 && me.data?.user?.email === email('t'), me.status);

  // Bad login
  const bad = await call('POST', '/auth/login', null, { email: email('t'), password: 'WrongPass1!' });
  ok('bad password rejected', bad.status === 401 || bad.status === 400, bad.status);

  const good = await call('POST', '/auth/login', null, { email: email('t'), password: PASS });
  ok('login works', good.status === 200 && !!good.data?.accessToken, good.status);

  await mongoose.disconnect();
  console.log('\n' + (fails === 0 ? 'ALL DEEP SMOKE PASSED' : `${fails} FAILED`));
  process.exit(fails ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  try { await mongoose.disconnect(); } catch { /* */ }
  process.exit(1);
});
