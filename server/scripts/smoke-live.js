/**
 * Live smoke against a running server (localhost:5000).
 * Creates temporary Feham accounts, exercises core flows, then exits.
 * Run: node scripts/smoke-live.js
 */
const mongoose = require('mongoose');
require('dotenv').config();

const BASE = process.env.SMOKE_BASE || 'http://localhost:5000/api';
const stamp = Date.now();
const PASSWORD = 'SmokePass1!';
const email = (who) => `smoke-${who}-${stamp}@feham.test`;

let fails = 0;
function ok(name, cond, detail = '') {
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
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

async function main() {
  const tReg = await call('POST', '/auth/register', null, {
    name: 'Smoke Teacher', email: email('t'), password: PASSWORD, role: 'Teacher',
  });
  ok('register teacher', tReg.status === 201, String(tReg.status));
  const tToken = tReg.data?.accessToken;
  ok('teacher token', !!tToken);

  const sReg = await call('POST', '/auth/register', null, {
    name: 'Smoke Student', email: email('s'), password: PASSWORD, role: 'Student',
  });
  ok('register student', sReg.status === 201, String(sReg.status));
  const sToken = sReg.data?.accessToken;
  ok('student token', !!sToken);

  const login = await call('POST', '/auth/login', null, { email: email('t'), password: PASSWORD });
  ok('login', login.status === 200, String(login.status));

  const free = await call('POST', '/courses', tToken, { title: `Smoke Free ${stamp}`, description: 'free course' });
  const paid = await call('POST', '/courses', tToken, { title: `Smoke Paid ${stamp}`, description: 'sold via marketplace' });
  ok('create courses', free.status === 201 && paid.status === 201, `${free.status}/${paid.status}`);
  const freeId = free.data?.course?._id;
  const paidId = paid.data?.course?._id;

  // Marketplace product gates paid enrolment (same as verify suite).
  await mongoose.connect(process.env.MONGODB_URI);
  const Product = require('../src/models/Product');
  await Product.create({
    title: `Smoke access ${stamp}`,
    type: 'course-access',
    priceCents: 1500,
    courseAccessGranted: paidId,
  });

  const lec = await call('POST', `/courses/${freeId}/lectures`, tToken, {
    title: 'Smoke lecture', type: 'richtext', richTextBody: 'Welcome to Feham.',
  });
  ok('create lecture', lec.status === 201, `${lec.status} ${lec.data?.error || lec.data?.lecture?._id || ''}`);

  const enrFree = await call('POST', `/courses/${freeId}/enroll`, sToken);
  const enrPaid = await call('POST', `/courses/${paidId}/enroll`, sToken);
  ok('enrol free', enrFree.status === 200, String(enrFree.status));
  ok('paid needs purchase', enrPaid.status === 403 && enrPaid.data?.code === 'PURCHASE_REQUIRED',
    `${enrPaid.status} ${enrPaid.data?.code || enrPaid.data?.error || ''}`);

  const quiz = await call('POST', '/quizzes', tToken, {
    title: 'Smoke Manual Quiz',
    courseId: freeId,
    questions: [{
      questionText: 'What is 2+2?',
      options: ['3', '4', '5', '6'],
      correctOptionIndex: 1,
      explanation: 'Arithmetic',
    }],
  });
  ok('manual quiz', quiz.status === 201, `${quiz.status} ${quiz.data?.quiz?._id || quiz.data?.error || ''}`);
  const quizId = quiz.data?.quiz?._id;
  const accessCode = quiz.data?.quiz?.accessCode;

  const live = await call('POST', `/quizzes/${quizId}/go-live`, tToken);
  ok('go-live', live.status === 200, String(live.status));

  const join = await call('POST', '/quizzes/join', sToken, { accessCode });
  ok('join quiz', join.status === 200, `${join.status} ${join.data?.quizId || join.data?.error || ''}`);

  const sub = await call('POST', `/quizzes/${quizId}/submit`, sToken, {
    answers: [{ questionIndex: 0, selectedOptionIndex: 1 }],
    durationSeconds: 45,
  });
  ok('submit quiz', sub.status === 200, `${sub.status} score=${sub.data?.score ?? sub.data?.error}`);

  const ai = await call('POST', '/quizzes/generate', tToken, {
    sourceType: 'prompt',
    prompt: 'basic photosynthesis for grade 8 students',
    numQuestions: 3,
    difficulty: 'easy',
    courseId: freeId,
  });
  ok('AI generate', ai.status === 201,
    `${ai.status} model=${ai.data?.quiz?.aiModel || ai.data?.error} n=${ai.data?.quiz?.questions?.length ?? 0}`);

  const open = await call('POST', `/courses/${freeId}/attendance/open`, tToken, { durationMinutes: 10 });
  ok('open attendance', open.status === 201, `${open.status} ${open.data?.attendance?._id || open.data?.error || ''}`);
  const session = open.data?.attendance;
  if (session?._id) {
    const checkin = await call('POST', `/attendance/${session._id}/checkin`, sToken, {
      sessionCode: session.sessionCode,
    });
    ok('check-in', checkin.status === 200, `${checkin.status} ${checkin.data?.error || 'ok'}`);
  } else {
    ok('check-in', false, 'no session');
  }

  const catalog = await call('GET', '/courses/catalog', sToken);
  ok('catalog', catalog.status === 200 && Array.isArray(catalog.data?.courses), String(catalog.status));

  const lb = await call('GET', `/leaderboard?scope=course&courseId=${freeId}`, sToken);
  ok('leaderboard', lb.status === 200, `${lb.status} ${lb.data?.error || 'ok'}`);

  const mine = await call('GET', '/quizzes/mine', tToken);
  ok('quiz list', mine.status === 200 && (mine.data?.quizzes?.length || 0) >= 2,
    `${mine.status} count=${mine.data?.quizzes?.length}`);

  await mongoose.disconnect();

  console.log('');
  console.log(fails === 0 ? 'ALL SMOKE CHECKS PASSED' : `${fails} SMOKE CHECK(S) FAILED`);
  process.exit(fails ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  try { await mongoose.disconnect(); } catch { /* ignore */ }
  process.exit(1);
});
