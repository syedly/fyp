#!/usr/bin/env node
/**
 * Feham end-to-end API verification (`npm run verify` in server/).
 *
 * - Uses a SEPARATE database on the same cluster ("feham_verify", or VERIFY_DB_NAME), derived from MONGODB_URI.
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
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { resolveMongoUri } = require('../src/config/db');

const User = require('../src/models/User');
const Quiz = require('../src/models/Quiz');
const QuizSubmission = require('../src/models/QuizSubmission');
const Product = require('../src/models/Product');
const PurchaseLedger = require('../src/models/PurchaseLedger');
const Attendance = require('../src/models/Attendance');

const VERIFY_DB = process.env.VERIFY_DB_NAME || 'feham_verify';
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
    env: { ...process.env, MONGODB_URI: uri, PORT, NODE_ENV: 'development', STRIPE_SECRET_KEY: '', SMTP_HOST: '', ALLOW_SELF_REGISTRATION: 'false', AUTH_RATE_LIMIT_MAX: '1000' },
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
  const email = (who) => `verify-${who}-${stamp}@feham.test`;
  const login = (who, password = PASSWORD) => call('POST', '/auth/login', null, { email: email(who), password });
  const ctx = {};

  // ----- auth (accounts are created by the Super Admin; self sign-up is closed)
  await check('auth: Super Admin logs in and creates teacher, second teacher, 2 students and an outsider', async () => {
    await User.create({
      name: 'Verify Super Admin', email: email('super'), passwordHash: await bcrypt.hash(PASSWORD, 12),
      role: 'Admin', adminType: 'SuperAdmin',
    });
    const su = await login('super');
    ctx.super = su.data.accessToken;
    const make = (who, role) => call('POST', '/academic/users', ctx.super, { name: `Verify ${who}`, email: email(who), password: PASSWORD, role, mustChangePassword: false });
    const created = await Promise.all([make('teacher', 'Teacher'), make('teacher2', 'Teacher'), make('s1', 'Student'), make('s2', 'Student'), make('outsider', 'Student')]);
    const logins = await Promise.all(['teacher', 'teacher2', 's1', 's2', 'outsider'].map((w) => login(w)));
    [ctx.teacher, ctx.teacher2, ctx.s1, ctx.s2, ctx.outsider] = logins.map((x) => x.data.accessToken);
    ctx.ids = Object.fromEntries(['teacher', 'teacher2', 's1', 's2', 'outsider'].map((w, i) => [w, created[i].data.user?._id]));
    return pass(su.status === 200 && created.every((x) => x.status === 201) && logins.every((x) => x.status === 200 && x.data.accessToken),
      `super ${su.status}, create ${created.map((x) => x.status).join(' ')}, login ${logins.map((x) => x.status).join(' ')}`);
  });
  await check('auth: self sign-up is closed (student and teacher -> 403 REGISTRATION_CLOSED; /auth/config says so)', async () => {
    const reg = (role) => call('POST', '/auth/register', null, { name: 'x', email: email(`reg-${role}`), password: PASSWORD, role });
    const [st, te, cfg] = await Promise.all([reg('Student'), reg('Teacher'), call('GET', '/auth/config')]);
    return pass(st.status === 403 && st.data.code === 'REGISTRATION_CLOSED' && te.status === 403 && cfg.data.selfRegistration === false,
      `student ${st.status} ${st.data.code}, teacher ${te.status}, config ${JSON.stringify(cfg.data)}`);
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

  // ----- AI generation (real Gemini call) + peer-to-peer quiz
  const aiUp = await fetch(`${AI_URL}/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok).catch(() => false);
  await check('AI: generate a practice quiz from the prompt "photosynthesis" (3 questions)', async () => {
    if (!aiUp) return skip('AI engine is not running');
    const t0 = Date.now();
    const r = await call('POST', '/quizzes/generate', ctx.s1, { sourceType: 'prompt', prompt: 'photosynthesis', difficulty: 'easy', numQuestions: 3 }, { timeoutMs: 300000 });
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    if (r.status === 503 && ['AI_BUSY', 'AI_ENGINE_DOWN'].includes(r.data.code)) return skip(`${r.data.code} after ${secs}s (Gemini busy or quota used up)`);
    ctx.peer = r.data.quiz;
    return pass(r.status === 201 && ctx.peer.questions.length === 3 && ctx.peer.mode === 'peer-to-peer', `HTTP ${r.status} in ${secs}s, model ${ctx.peer?.aiModel}`);
  });
  await check('AI: URL source blocks private addresses (http://127.0.0.1 -> 422 INVALID_URL)', async () => {
    if (!aiUp) return skip('AI engine is not running');
    const r = await call('POST', '/quizzes/generate', ctx.s1, { sourceType: 'url', url: 'http://127.0.0.1', numQuestions: 3 });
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

  await phase1Checks(ctx, { email, login });
}

// ---------------------------------------------------------------------------- Phase 1: RBAC, accounts, audit log

const settle = () => new Promise((r) => setTimeout(r, 400)); // audit rows are written just after the response

async function phase1Checks(ctx, { email, login }) {
  const mkUser = (who, body) => call('POST', '/academic/users', ctx.super, { name: `Verify ${who}`, email: email(who), password: PASSWORD, mustChangePassword: false, ...body });

  await check('rbac: Super Admin has every permission; catalog has 9 offices and the new module groups', async () => {
    const [me, cat] = await Promise.all([call('GET', '/auth/me', ctx.super), call('GET', '/academic/permissions-catalog', ctx.super)]);
    ctx.superId = me.data.user?._id;
    const all = Object.keys(cat.data.permissions || {});
    const groups = (cat.data.moduleGroups || []).map((g) => g.key);
    const wanted = ['exams', 'finance', 'library', 'admission', 'student_affairs', 'hr', 'it', 'audit', 'announcements', 'messaging'];
    return pass(me.data.user?.effectivePermissions?.length === all.length && cat.data.offices?.length === 9 && wanted.every((g) => groups.includes(g)),
      `effective ${me.data.user?.effectivePermissions?.length}/${all.length}, offices ${cat.data.offices?.length}, missing groups ${wanted.filter((g) => !groups.includes(g)).join(',') || 'none'}`);
  });

  await check('rbac: Examination Sub Admin gets its preset; offerings 200, departments/faculty create/audit/stats 403', async () => {
    const made = await mkUser('exam', { role: 'Admin', adminType: 'SubAdmin', subAdminOffice: 'Examination' });
    ctx.examId = made.data.user?._id;
    const perms = made.data.user?.permissions || [];
    ctx.exam = (await login('exam')).data.accessToken;
    const [off, dep, fac, aud, stats] = await Promise.all([
      call('GET', '/academic/offerings', ctx.exam),
      call('GET', '/academic/departments', ctx.exam),
      call('POST', '/academic/faculties', ctx.exam, { name: 'Nope', code: 'NOPE' }),
      call('GET', '/audit-logs', ctx.exam),
      call('GET', '/admin/stats', ctx.exam),
    ]);
    return pass(made.status === 201 && perms.includes('exam.results.publish') && !perms.includes('admin.departments.view')
      && off.status === 200 && dep.status === 403 && dep.data.code === 'MISSING_PERMISSION' && fac.status === 403 && aud.status === 403 && stats.status === 403,
    `create ${made.status} (${perms.length} perms), offerings ${off.status}, departments ${dep.status} ${dep.data.code}, faculty create ${fac.status}, audit ${aud.status}, stats ${stats.status}`);
  });

  await check('rbac: Super Admin adjusts checkboxes (takes effect at once; "*", unknown and teacher keys dropped)', async () => {
    const before = await call('GET', '/academic/departments', ctx.exam);
    const cur = (await call('GET', '/auth/me', ctx.exam)).data.user.permissions;
    const upd = await call('PATCH', `/academic/users/${ctx.examId}`, ctx.super, { permissions: [...cur, 'admin.departments.view', '*', 'not.a.permission', 'teacher.dashboard'] });
    const p = upd.data.user?.permissions || [];
    const after = await call('GET', '/academic/departments', ctx.exam); // same token: permissions are read fresh
    return pass(before.status === 403 && upd.status === 200 && p.includes('admin.departments.view') && !p.includes('*') && !p.includes('not.a.permission') && !p.includes('teacher.dashboard') && after.status === 200,
      `before ${before.status}, update ${upd.status}, stored "*" ${p.includes('*')}, after ${after.status}`);
  });

  await check('rbac: an admin with no adminType and no permissions gets no bypass (403)', async () => {
    await User.collection.insertOne({ name: 'Verify Untyped', email: email('untyped'), passwordHash: await bcrypt.hash(PASSWORD, 12), role: 'Admin', roles: ['Admin'], permissions: [], status: 'Active', createdAt: new Date() });
    const tok = (await login('untyped')).data.accessToken;
    const [dep, users, me] = await Promise.all([call('GET', '/academic/departments', tok), call('GET', '/academic/users', tok), call('GET', '/auth/me', tok)]);
    return pass(dep.status === 403 && users.status === 403 && me.data.user?.effectivePermissions?.length === 0,
      `departments ${dep.status}, users ${users.status}, effective ${me.data.user?.effectivePermissions?.length}, type ${me.data.user?.adminType}`);
  });

  await check('rbac: only the Super Admin manages admins (Sub Admin with user rights: admin create/promote/edit super/reset admin -> 403; student 201)', async () => {
    const cat = await call('GET', '/academic/permissions-catalog', ctx.super);
    const made = await mkUser('acad', { role: 'Admin', adminType: 'SubAdmin', subAdminOffice: 'Academic',
      permissions: [...cat.data.officePresets.Academic, 'admin.users.view', 'admin.users.create', 'admin.users.edit', 'admin.users.status'] });
    ctx.acadId = made.data.user?._id;
    ctx.acad = (await login('acad')).data.accessToken;
    const [mkAdmin, promote, editSuper, resetAdmin, selfPerm, student] = await Promise.all([
      call('POST', '/academic/users', ctx.acad, { name: 'x', email: email('evil'), password: PASSWORD, role: 'Admin', adminType: 'SuperAdmin' }),
      call('PATCH', `/academic/users/${ctx.ids.s1}`, ctx.acad, { role: 'Admin' }),
      call('PATCH', `/academic/users/${ctx.superId}`, ctx.acad, { name: 'Hacked' }),
      call('POST', `/academic/users/${ctx.examId}/reset-password`, ctx.acad, {}),
      call('PATCH', `/academic/users/${ctx.acadId}`, ctx.acad, { permissions: ['audit.logs.view'] }),
      call('POST', '/academic/users', ctx.acad, { name: 'Verify Temp Student', email: email('temp'), role: 'Student' }),
    ]);
    ctx.tempPassword = student.data.temporaryPassword;
    const denied = [mkAdmin, promote, editSuper, resetAdmin, selfPerm];
    return pass(made.status === 201 && denied.every((r) => r.status === 403) && student.status === 201 && /^Fh-/.test(ctx.tempPassword || '') && student.data.user?.mustChangePassword === true,
      `denied ${denied.map((r) => `${r.status}${r.data.code ? ` ${r.data.code}` : ''}`).join(', ')}; student ${student.status}, temp password ${ctx.tempPassword ? 'issued' : 'missing'}`);
  });

  await check('accounts: a temporary password must be changed first (403 PASSWORD_CHANGE_REQUIRED, wrong/weak 400, then works)', async () => {
    const first = await login('temp', ctx.tempPassword);
    const tok = first.data.accessToken;
    const [blocked, me] = await Promise.all([call('GET', '/courses/catalog', tok), call('GET', '/auth/me', tok)]);
    const wrong = await call('POST', '/auth/change-password', tok, { currentPassword: 'Wrong12345', newPassword: 'NewPass123' });
    const weak = await call('POST', '/auth/change-password', tok, { currentPassword: ctx.tempPassword, newPassword: 'short' });
    const ok = await call('POST', '/auth/change-password', tok, { currentPassword: ctx.tempPassword, newPassword: 'NewPass123' });
    const after = await call('GET', '/courses/catalog', ok.data.accessToken);
    const oldPw = await login('temp', ctx.tempPassword);
    return pass(first.data.user?.mustChangePassword === true && blocked.status === 403 && blocked.data.code === 'PASSWORD_CHANGE_REQUIRED' && me.status === 200
      && wrong.status === 400 && weak.status === 400 && ok.status === 200 && ok.data.user?.mustChangePassword === false && after.status === 200 && oldPw.status === 401,
    `blocked ${blocked.status} ${blocked.data.code}, me ${me.status}, wrong ${wrong.status}, weak ${weak.status}, change ${ok.status}, after ${after.status}, old password ${oldPw.status}`);
  });

  await check('accounts: deactivation ends sessions at once (token 401, refresh 401, login 403); reactivate works; no self-deactivation', async () => {
    const before = await login('outsider');
    const cookie = refreshCookie(before);
    const off = await call('PATCH', `/academic/users/${ctx.ids.outsider}/status`, ctx.super, { status: 'Inactive', reason: 'verify' });
    const [tokenUse, refresh, relogin] = await Promise.all([
      call('GET', '/auth/me', before.data.accessToken),
      call('POST', '/auth/refresh', null, undefined, { headers: { Cookie: cookie } }),
      login('outsider'),
    ]);
    const on = await call('PATCH', `/academic/users/${ctx.ids.outsider}/status`, ctx.super, { status: 'Active' });
    const back = await login('outsider');
    ctx.outsider = back.data.accessToken;
    const self = await call('PATCH', `/academic/users/${ctx.superId}/status`, ctx.super, { status: 'Inactive' });
    return pass(off.status === 200 && tokenUse.status === 401 && tokenUse.data.code === 'ACCOUNT_INACTIVE' && refresh.status === 401
      && relogin.status === 403 && relogin.data.code === 'ACCOUNT_INACTIVE' && on.status === 200 && back.status === 200 && self.status === 403,
    `deactivate ${off.status}, old token ${tokenUse.status} ${tokenUse.data.code}, refresh ${refresh.status}, login ${relogin.status}, reactivate ${on.status}, login ${back.status}, self ${self.status}`);
  });

  await check('rbac: teachers and students get 403 on /academic, /admin and /audit-logs', async () => {
    const r = await Promise.all([
      call('GET', '/academic/users', ctx.teacher), call('GET', '/admin/stats', ctx.teacher), call('GET', '/audit-logs', ctx.teacher),
      call('GET', '/academic/departments', ctx.s1), call('POST', '/academic/users', ctx.s1, { name: 'x', email: email('x'), role: 'Admin' }),
    ]);
    return pass(r.every((x) => x.status === 403), r.map((x) => x.status).join(' '));
  });

  await check('audit: create/update/delete logged with actor, IP and id; secrets redacted; logins and failures logged; filters and CSV', async () => {
    const fac = await call('POST', '/academic/faculties', ctx.super, { name: 'Verify Faculty', code: `VF${String(Date.now()).slice(-5)}` });
    const fid = fac.data.item?._id;
    await call('PATCH', `/academic/faculties/${fid}`, ctx.super, { deanName: 'Dr Verify' });
    await call('DELETE', `/academic/faculties/${fid}`, ctx.super);
    await login('s1', 'WrongPassword1');
    await settle();
    const [trail, users, failed, onlyFailed, csv] = await Promise.all([
      call('GET', `/audit-logs?resource=academic/faculties&search=${fid}`, ctx.super),
      call('GET', '/audit-logs?resource=academic/users&action=create&limit=50', ctx.super),
      call('GET', `/audit-logs?resource=auth&action=login-failed&search=${encodeURIComponent(email('s1'))}`, ctx.super),
      call('GET', '/audit-logs?outcome=failed&limit=100', ctx.super),
      call('GET', '/audit-logs/export?resource=academic/faculties', ctx.super, undefined, { raw: true }),
    ]);
    const actions = (trail.data.items || []).map((l) => l.action).sort();
    const sample = (trail.data.items || [])[0] || {};
    const redacted = (users.data.items || []).some((l) => l.changes?.password === '[redacted]');
    const csvText = csv.data.toString('utf8');
    return pass(fac.status === 201 && actions.join() === 'create,delete,update' && sample.actorEmail === email('super') && sample.ip && sample.resourceId === fid
      && redacted && failed.data.items?.length >= 1 && (onlyFailed.data.items || []).every((l) => l.success === false)
      && /text\/csv/.test(csv.headers.get('content-type')) && csvText.startsWith('time,actor'),
    `actions [${actions}], actor ${sample.actorEmail === email('super')}, ip "${sample.ip}", redacted ${redacted}, login-failed ${failed.data.items?.length}, csv ${csv.status}`);
  });

  await check('validation: admin and teacher routes reject bad input (bad id, operator object, repeated query, bad enum) with 400', async () => {
    const r = await Promise.all([
      call('GET', '/academic/courses/not-an-id', ctx.super),
      call('POST', '/academic/departments', ctx.super, { name: { $gt: '' }, code: 'X', facultyId: 'x' }),
      call('GET', '/academic/users?role=Admin&role=Teacher', ctx.super),
      call('POST', '/academic/users', ctx.super, { name: 'x', email: 'bad', role: 'Student' }),
      call('PATCH', `/academic/users/${ctx.ids.s2}/status`, ctx.super, { status: 'Gone' }),
      call('POST', '/teacher/timetable', ctx.teacher, { time: '9', day: 9 }),
      call('POST', '/admin/faculty', ctx.super, { personal: 'not-an-object' }),
    ]);
    return pass(r.every((x) => x.status === 400 && x.data.code === 'VALIDATION_ERROR'), r.map((x) => x.status).join(' '));
  });
}

// ---------------------------------------------------------------------------- main

(async () => {
  if (process.env.NODE_ENV === 'production') { console.error('Refusing to run: NODE_ENV is "production".'); process.exit(1); }
  if (!process.env.MONGODB_URI) { console.error('MONGODB_URI is not set in server/.env'); process.exit(1); }
  const mainDb = databaseName(process.env.MONGODB_URI);
  if (VERIFY_DB === 'feham' || VERIFY_DB === mainDb) {
    console.error(`Refusing to run: the verify database "${VERIFY_DB}" must not be the main database ("${mainDb}").`);
    process.exit(1);
  }
  const uri = withDatabase(await resolveMongoUri(process.env.MONGODB_URI), VERIFY_DB);
  console.log(`Feham verification — database "${VERIFY_DB}" (main database "${mainDb}" is not touched), test server on port ${PORT}\n`);

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000, family: 4 });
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
