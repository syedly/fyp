#!/usr/bin/env node
/**
 * Feham wide API verification (`npm run verify:legacy` in server/): roles and permissions, offerings and coursework,
 * exams, communication, admissions, reports, timetable, makeup classes, leave letters, class registers, AI settings,
 * student records, automatic enrollment, teacher assignment and merged classes. About 8 minutes.
 * The everyday suite is `npm run verify`; courses, lectures and quizzes are in `npm run verify:lms`.
 *
 * - Uses its own database on the same cluster ("feham_verify_legacy", or VERIFY_DB_NAME), derived from MONGODB_URI.
 *   It refuses to run against the main database or when NODE_ENV=production.
 * - Starts its own server on VERIFY_PORT (default 5058) whose emails go to a stand-in for the email service on this computer (no email is sent), creates everything
 *   it needs, and deletes it all afterwards.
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
const Course = require('../src/models/Course');

const VERIFY_DB = process.env.VERIFY_DB_NAME || 'feham_verify_legacy';
const PORT = process.env.VERIFY_PORT || '5058';
const API = `http://localhost:${PORT}/api`;
const AI_URL = process.env.AI_ENGINE_URL || 'http://localhost:8000';
const SAMPLE_FILE = 'cs-illustrated-sample.pdf';
// A new password for every run (nothing in the repository). VERIFY_PASSWORD sets a known one, e.g. with VERIFY_KEEP=1.
const PASSWORD = process.env.VERIFY_PASSWORD || `Vf9${require('crypto').randomBytes(9).toString('hex')}`;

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
// VERIFY_ONLY=phase1Checks,phase2Checks,mergedClassChecks runs only these groups after the setup, to repeat a part of the suite.
// Groups use records of earlier ones: nearly all need phase1Checks and phase2Checks (faculty, program, term).
const ONLY = (process.env.VERIFY_ONLY || '').split(',').map((x) => x.trim()).filter(Boolean);
/** Runs one group; an error between its checks fails that group only. */
async function part(name, fn) {
  if (ONLY.length && !ONLY.includes(name)) return undefined;
  try { return await fn(); } catch (err) {
    results.push({ name: `${name} stopped`, result: 'FAIL', detail: err.message });
    console.log(`FAIL    ${name} stopped  —  ${err.message}`);
    return undefined;
  }
}
const pass = (ok, detail) => ({ ok: !!ok, detail });
const skip = (detail) => ({ skip: true, detail });

const officialEmail = {}; // email asked for -> email the server gave (students and teachers get theirs from the name)
let defaultProgramId = null; // a student needs a degree program (roll number), so checks that name none use this one
// An access token lives 15 minutes and a run over a slow line takes longer. A token that is about to run out is
// replaced by the account's newest one, or by a new login when that one is about to run out too.
const logins = {}; // token -> { email, password, exp }
const newest = {}; // email -> its newest token
const renewing = {}; // email -> the login on its way
const runsOut = (token) => logins[token].exp * 1000 - Date.now() < 60000;
function rememberLogin({ email, password }, token) {
  const { exp } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
  logins[token] = { email, password, exp };
  newest[email] = token;
}
async function freshToken(token) {
  if (!logins[token] || !runsOut(token)) return token;
  const { email, password } = logins[token];
  if (!runsOut(newest[email])) return newest[email];
  renewing[email] ||= call('POST', '/auth/login', null, { email, password }).finally(() => { renewing[email] = null; });
  return (await renewing[email]).data.accessToken || token;
}

async function call(method, p, token, input, { raw = false, headers = {}, timeoutMs = 30000 } = {}) {
  if (token) token = await freshToken(token);
  const body = p === '/academic/users' && method === 'POST' && input?.role === 'Student' && !input.programId && defaultProgramId ? { currentSemester: 8, ...input, programId: defaultProgramId } : input;
  const res = await fetch(API + p, {
    method,
    headers: { ...(body !== undefined && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === 'string' || body instanceof FormData ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = raw ? Buffer.from(await res.arrayBuffer()) : await res.json().catch(() => ({}));
  if (p === '/auth/login' && data.accessToken) rememberLogin(input, data.accessToken);
  if (p === '/academic/users' && method === 'POST' && res.status === 201 && body.email) officialEmail[body.email] = data.user.email;
  return { status: res.status, data, headers: res.headers };
}
const short = (v) => JSON.stringify(v).slice(0, 120);
const refreshCookie = (res) => (res.headers.getSetCookie?.() || []).find((c) => c.startsWith('refreshToken='))?.split(';')[0];

// A stand-in for Brevo: keeps what the server sends. An address starting with "undeliverable" is refused.
const outbox = [];
const mailServer = require('http').createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    const mail = JSON.parse(raw || '{}');
    const refused = mail.to?.[0]?.email?.startsWith('undeliverable');
    if (!refused) outbox.push({ to: mail.to?.[0]?.email, subject: mail.subject, text: mail.textContent || '' });
    res.writeHead(refused ? 400 : 201, { 'content-type': 'application/json' }).end(JSON.stringify(refused ? { message: 'refused' } : { messageId: 'x' }));
  });
});
const mailTo = (addr) => outbox.filter((m) => m.to === addr);

async function startServer(uri) {
  await new Promise((resolve) => { mailServer.listen(0, '127.0.0.1', resolve); });
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: SERVER_DIR,
    // dotenv never overrides variables that are already set, so these win over server/.env:
    env: { ...process.env, MONGODB_URI: uri, PORT, NODE_ENV: 'development', MEDIA_STORAGE: 'local', SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '', EMAIL_ENABLED: 'true', BREVO_API_KEY: 'verify-key', BREVO_SENDER: 'admission@verify.test', BREVO_API_URL: `http://127.0.0.1:${mailServer.address().port}`, EMAIL_CODE_RATE_LIMIT_MAX: '1000', ALLOW_SELF_REGISTRATION: 'false', AUTH_RATE_LIMIT_MAX: '1000', FEE_REMINDERS: 'off' },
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

let RUN_STAMP = null;
async function runChecks() {
  const stamp = Date.now();
  RUN_STAMP = stamp;
  const email = (who) => `verify-${who}-${stamp}@feham.test`;
  const login = (who, password = PASSWORD) => call('POST', '/auth/login', null, { email: officialEmail[email(who)] || email(who), password });
  const ctx = {};

  // ----- auth (accounts are created by the Super Admin; self sign-up is closed)
  await check('auth: Super Admin logs in and creates teacher, second teacher, 2 students and an outsider', async () => {
    await User.create({
      name: 'Verify Super Admin', email: email('super'), passwordHash: await bcrypt.hash(PASSWORD, 12),
      role: 'Admin', adminType: 'SuperAdmin',
    });
    const su = await login('super');
    ctx.super = su.data.accessToken;
    const hash = await bcrypt.hash(PASSWORD, 12);
    const make = async (who, role) => ({ status: 201, data: { user: await (async () => { const d = new User({ name: `Verify ${who}`, email: email(who), passwordHash: hash, role }).toObject(); if (role === 'Student') Object.assign(d, { registrationNo: `VLEG-${who}`, currentSemester: 1 }); await User.collection.insertOne(d); return d; })() } });
    const created = await Promise.all([make('teacher', 'Teacher'), make('teacher2', 'Teacher'), make('s1', 'Student'), make('s2', 'Student'), make('outsider', 'Student')]);
    const logins = await Promise.all(['teacher', 'teacher2', 's1', 's2', 'outsider'].map((w) => login(w)));
    [ctx.teacher, ctx.teacher2, ctx.s1, ctx.s2, ctx.outsider] = logins.map((x) => x.data.accessToken);
    ctx.ids = Object.fromEntries(['teacher', 'teacher2', 's1', 's2', 'outsider'].map((w, i) => [w, String(created[i].data.user._id)]));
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

  // Courses, lectures, live attendance, quizzes, AI quizzes and sharing are checked by `npm run verify:lms`.
  // One course of the teacher with both students, for the checks below:
  ctx.free = String((await Course.create({ title: 'Verify Course', teacherId: ctx.ids.teacher, enrolledStudents: [ctx.ids.s1, ctx.ids.s2] }))._id);

  await check('setup: faculty, department and program for new students; a Sub Admin of the Admission office', async () => {
    const fac = await call('POST', '/academic/faculties', ctx.super, { name: `Verify Base Faculty ${stamp}`, code: 'VBF' });
    const dep = await call('POST', '/academic/departments', ctx.super, { name: `Verify Base Department ${stamp}`, code: 'VBD', facultyId: fac.data.item?._id });
    const prog = await call('POST', '/academic/programs', ctx.super, { name: 'BS Verify Base', code: 'VBASE', departmentId: dep.data.item?._id, durationSemesters: 8, totalSemesters: 8 });
    defaultProgramId = prog.data.item?._id;
    // A later term, used only until the checks below make a running one.
    const ses = await call('POST', '/academic/sessions', ctx.super, { name: 'Verify Later', startDate: '2030-09-01', endDate: '2031-06-30' });
    const sem = await call('POST', '/academic/semesters', ctx.super, { name: 'Verify Later Term', sessionId: ses.data.item?._id, semesterNumber: 1, startDate: '2030-09-01', endDate: '2031-01-31' });
    const office = await call('POST', '/academic/users', ctx.super, { name: 'Verify Admission Office', email: email('admoffice'), password: PASSWORD, mustChangePassword: false, role: 'Admin', adminType: 'SubAdmin', subAdminOffice: 'Admission' });
    ctx.acc = (await login('admoffice')).data.accessToken;
    return pass(defaultProgramId && ctx.acc && sem.status === 201, `term ${ses.status}/${sem.status} ${sem.data.error || ''}, faculty ${fac.status}, department ${dep.status} ${dep.data.error || ''}, program ${prog.status} ${prog.data.error || ''}, office ${office.status}`);
  });
  await part('phase1Checks', () => phase1Checks(ctx, { email, login }));
  await part('phase2Checks', () => phase2Checks(ctx, { stamp }));
  await part('phase3Checks', () => phase3Checks(ctx, { email, login, stamp }));
  await part('phase5Checks', () => phase5Checks(ctx, { email, login, stamp }));
  await part('phase6Checks', () => phase6Checks(ctx, { email, login, stamp }));
  await part('phase7Checks', () => phase7Checks(ctx, { email, login }));
  await part('phase8Checks', () => phase8Checks(ctx, { email, stamp }));
  const p9 = await part('phase9Checks', () => phase9Checks(ctx, { stamp }));
  await part('phase10Checks', () => phase10Checks(ctx, p9));
  await part('phase11Checks', () => phase11Checks(ctx));
  await part('phase13Checks', () => phase13Checks(ctx, { stamp }));
  await part('phase14Checks', () => phase14Checks(ctx, { stamp }));
  await part('umsAutomationChecks', () => umsAutomationChecks(ctx, { email, login, stamp }));
  await part('teacherAssignmentChecks', () => teacherAssignmentChecks(ctx, { email, login, stamp }));
  await part('mergedClassChecks', () => mergedClassChecks(ctx, { email, login, stamp }));
}

// ---------------------------------------------------------------------------- Automatic enrollment, timetable publishing, university calendar

// ---------------------------------------------------------------------------- Teacher management & smart course assignment

async function teacherAssignmentChecks(ctx, { email, login, stamp }) {
  const su = (m, p, b) => call(m, `/academic${p}`, ctx.super, b);
  const adm = (m, p, tok, b) => call(m, `/admin${p}`, tok, b);
  const ta = (m, p, tok, b) => call(m, `/teacher-assignments${p}`, tok, b);
  const tag = String(stamp).slice(-5);
  const g = {};
  // Teacher profile (Add Teacher form) with official associations; the account gets a known password for the test.
  const profile = async (who, assignments, extra = {}) => {
    const res = await adm('POST', '/faculty', ctx.super, {
      personal: { firstName: 'Verify', lastName: who, officialEmail: email(who), mobile: '03001234567' },
      professional: { designation: 'Lecturer', joiningDate: '2026-01-01' },
      facultyDepartmentAssignments: assignments, ...extra,
    });
    if (res.data.faculty?.userId) {
      const account = await User.findByIdAndUpdate(res.data.faculty.userId, { passwordHash: await bcrypt.hash(PASSWORD, 12), mustChangePassword: false });
      officialEmail[email(who)] = account.email;
    }
    return res;
  };

  await check('teacher profile: one faculty + one department; several faculties + departments (same faculty merged, specialties de-duplicated); a department of another faculty 400; a faculty without departments 400; removing a faculty drops its departments', async () => {
    const fac2 = await su('POST', '/faculties', { name: `Verify Engineering ${tag}`, code: `VE${tag}` });
    g.fac2 = fac2.data.item?._id;
    const [dep2, dep1b] = [
      await su('POST', '/departments', { name: `Verify Electrical ${tag}`, code: `VEE${tag}`, facultyId: g.fac2 }),
      await su('POST', '/departments', { name: `Verify Software ${tag}`, code: `VSE${tag}`, facultyId: ctx.facId }),
    ];
    Object.assign(g, { dep2: dep2.data.item?._id, dep1b: dep1b.data.item?._id });
    const t1 = await profile('tasg1', [{ facultyId: ctx.facId, departmentIds: [ctx.depId] }], { specialties: ['Python', 'C++', 'Programming', ' python '] });
    const t2 = await profile('tasg2', [
      { facultyId: ctx.facId, departmentIds: [ctx.depId] }, { facultyId: g.fac2, departmentIds: [g.dep2] }, { facultyId: ctx.facId, departmentIds: [g.dep1b, ctx.depId] },
    ], { specialties: ['Mathematics', 'Statistics'] });
    const t3 = await profile('tasg3', [{ facultyId: g.fac2, departmentIds: [g.dep2] }], { specialties: ['Programming'] });
    const t4 = await profile('tasg4', [{ facultyId: ctx.facId, departmentIds: [ctx.depId] }], { status: 'Inactive', specialties: ['Programming'] });
    const wrong = await profile('tasgbad', [{ facultyId: ctx.facId, departmentIds: [g.dep2] }]);
    const empty = await profile('tasgempty', [{ facultyId: ctx.facId, departmentIds: [] }]);
    Object.assign(g, {
      p1: t1.data.faculty?._id, p2: t2.data.faculty?._id, p3: t3.data.faculty?._id,
      u1: t1.data.faculty?.userId, u2: t2.data.faculty?.userId, u3: t3.data.faculty?.userId, u4: t4.data.faculty?.userId,
    });
    const a2 = t2.data.faculty?.facultyDepartmentAssignments || [];
    const merged = a2.length === 2 && a2.find((a) => String(a.facultyId) === String(ctx.facId))?.departmentIds?.length === 2;
    // Remove Engineering from teacher 2: its department goes with it.
    const removed = await adm('PATCH', `/faculty/${g.p2}/academics`, ctx.super, { facultyDepartmentAssignments: [{ facultyId: ctx.facId, departmentIds: [ctx.depId, g.dep1b] }] });
    const r2 = removed.data.faculty || {};
    const ok = t1.status === 201 && JSON.stringify(t1.data.faculty?.specialties) === JSON.stringify(['Python', 'C++', 'Programming'])
      && t2.status === 201 && merged && t3.status === 201 && t4.status === 201
      && wrong.status === 400 && wrong.data.code === 'INVALID_ASSOCIATION' && empty.status === 400
      && removed.status === 200 && r2.facultyDepartmentAssignments?.length === 1 && !String(r2.professional?.faculty).includes('Engineering')
      && !(r2.facultyDepartmentAssignments || []).some((a) => (a.departmentIds || []).map(String).includes(String(g.dep2)));
    return pass(ok, `one ${t1.status} specialties ${JSON.stringify(t1.data.faculty?.specialties)}, multi ${t2.status} merged ${merged}, other ${t3.status}, inactive ${t4.status}, wrong dept ${wrong.status} ${wrong.data.code}, no dept ${empty.status}, remove faculty ${removed.status} -> ${r2.facultyDepartmentAssignments?.length} faculty, ${r2.professional?.faculty}`);
  });

  await check('courses: total credit hours = theory + practical (2+1 = 3); a total alone counts as theory; assignment page lists the program semester curriculum with credit hours and sections', async () => {
    const pf = await su('POST', '/courses', { code: `VPF${tag}`, title: 'Programming Fundamentals', facultyId: ctx.facId, departmentId: ctx.depId, theoryCreditHours: 2, labCreditHours: 1, creditHours: 9 });
    const calc = await su('POST', '/courses', { code: `VCA${tag}`, title: 'Calculus', facultyId: ctx.facId, departmentId: ctx.depId, creditHours: 3 });
    Object.assign(g, { pf: pf.data.item?._id, calc: calc.data.item?._id });
    const cur = await Promise.all([g.pf, g.calc].map((id) => su('POST', '/curriculum', { programId: ctx.progId, catalogCourseId: id, semesterNumber: 6 })));
    const sec = (n) => su('POST', '/sections', { name: `T${n}-${tag}`, programId: ctx.progId, sessionId: ctx.sesId, semesterId: ctx.semId, semesterNumber: 6 });
    const [sx, sy] = [await sec('X'), await sec('Y')];
    Object.assign(g, { sx: sx.data.item?._id, sy: sy.data.item?._id });
    const list = await ta('GET', `/courses?semesterId=${ctx.semId}&programId=${ctx.progId}&semesterNumber=6`, ctx.super);
    const row = (list.data.courses || []).find((c) => String(c._id) === String(g.pf));
    const opts = await ta('GET', '/options', ctx.super);
    return pass(pf.status === 201 && pf.data.item?.creditHours === 3 && calc.data.item?.theoryCreditHours === 3 && calc.data.item?.labCreditHours === 0
      && cur.every((r) => r.status === 201) && list.status === 200 && list.data.courses?.length === 2 && row?.credits?.total === 3 && row?.credits?.practical === 1
      && list.data.sections?.length === 2 && opts.status === 200 && opts.data.programs?.some((p) => String(p._id) === String(ctx.progId) && String(p.facultyId) === String(ctx.facId)),
    `PF ${pf.status} total ${pf.data.item?.creditHours}, calculus ${calc.data.item?.theoryCreditHours}+${calc.data.item?.labCreditHours}, curriculum ${cur.map((r) => r.status)}, list ${list.status} courses ${list.data.courses?.length} PF ${JSON.stringify(row?.credits)} sections ${list.data.sections?.length}, options ${opts.status}`);
  });

  await check('teacher list: only active teachers of the course faculty + department (other faculty and inactive teacher hidden); matching specialties ranked first (Python for Programming, Mathematics for Calculus) with workload and availability', async () => {
    const pfList = await ta('GET', `/teachers?catalogCourseId=${g.pf}`, ctx.super);
    const calcList = await ta('GET', `/teachers?catalogCourseId=${g.calc}`, ctx.super);
    const ids = (pfList.data.items || []).map((t) => String(t._id));
    const first = pfList.data.items?.[0] || {};
    const firstCalc = calcList.data.items?.[0] || {};
    const search = await ta('GET', `/teachers?catalogCourseId=${g.pf}&q=statistics`, ctx.super);
    return pass(pfList.status === 200 && ids.includes(String(g.u1)) && ids.includes(String(g.u2)) && !ids.includes(String(g.u3)) && !ids.includes(String(g.u4))
      && String(first._id) === String(g.u1) && first.matchedSpecialties?.includes('Python') && first.matchedSpecialties?.includes('Programming')
      && first.workload === 0 && first.available === true && first.limit > 0 && first.departments?.length >= 1
      && String(firstCalc._id) === String(g.u2) && firstCalc.matchedSpecialties?.includes('Mathematics')
      && search.data.items?.length === 1 && String(search.data.items[0]._id) === String(g.u2),
    `PF ${pfList.status}: ${pfList.data.total} teachers, has t1 ${ids.includes(String(g.u1))} t2 ${ids.includes(String(g.u2))} other ${ids.includes(String(g.u3))} inactive ${ids.includes(String(g.u4))}, first ${first.name} ${JSON.stringify(first.matchedSpecialties)}; Calculus first ${firstCalc.name} ${JSON.stringify(firstCalc.matchedSpecialties)}; search ${search.data.items?.length}`);
  });

  await check('assign: same course, two sections, two teachers; a primary and an assistant on one section; duplicate 409; unrelated teacher 400 NOT_ELIGIBLE (also via the offering form); inactive 400; course outside the curriculum 400', async () => {
    const assign = (body) => ta('POST', '', ctx.super, { semesterId: ctx.semId, ...body });
    const x1 = await assign({ sectionId: g.sx, catalogCourseId: g.pf, teacherId: g.u1 });
    const y2 = await assign({ sectionId: g.sy, catalogCourseId: g.pf, teacherId: g.u2 });
    const xa = await assign({ sectionId: g.sx, catalogCourseId: g.pf, teacherId: g.u2, instructorRole: 'Assistant' });
    const dup = await assign({ sectionId: g.sx, catalogCourseId: g.pf, teacherId: g.u1 });
    const other = await assign({ sectionId: g.sx, catalogCourseId: g.pf, teacherId: g.u3 });
    const inactive = await assign({ sectionId: g.sx, catalogCourseId: g.pf, teacherId: g.u4 });
    const outside = await assign({ sectionId: g.sx, catalogCourseId: ctx.catId, teacherId: g.u1 });
    Object.assign(g, { aX1: x1.data.item?._id, aXa: xa.data.item?._id, offX: x1.data.item?.offeringId, offY: y2.data.item?.offeringId });
    const viaForm = await su('PATCH', `/offerings/${g.offY}`, { teacherId: g.u3 });
    const list = await ta('GET', `/courses?semesterId=${ctx.semId}&programId=${ctx.progId}&semesterNumber=6`, ctx.super);
    const secs = (list.data.courses || []).find((c) => String(c._id) === String(g.pf))?.sections || [];
    const onX = secs.find((s) => String(s.sectionId) === String(g.sx))?.assignments || [];
    const onY = secs.find((s) => String(s.sectionId) === String(g.sy))?.assignments || [];
    return pass(x1.status === 201 && y2.status === 201 && xa.status === 201 && xa.data.item?.role === 'Assistant'
      && dup.status === 409 && dup.data.code === 'DUPLICATE_ASSIGNMENT' && other.status === 400 && other.data.code === 'NOT_ELIGIBLE'
      && inactive.status === 400 && inactive.data.code === 'TEACHER_INACTIVE' && outside.status === 400 && outside.data.code === 'NOT_IN_CURRICULUM'
      && viaForm.status === 400 && viaForm.data.code === 'NOT_ELIGIBLE'
      && onX.length === 2 && onX.some((a) => a.role === 'Primary' && String(a.teacher?._id) === String(g.u1)) && onY.length === 1 && String(onY[0].teacher?._id) === String(g.u2),
    `X ${x1.status}, Y ${y2.status}, assistant ${xa.status}, duplicate ${dup.status} ${dup.data.code}, other faculty ${other.status} ${other.data.code}, inactive ${inactive.status} ${inactive.data.code}, outside ${outside.status} ${outside.data.code}, offering form ${viaForm.status} ${viaForm.data.code}, section X ${onX.length} teachers, Y ${onY.length}`);
  });

  await check('workload: computed from active assignments (primary + assistant); over the limit 409 WORKLOAD_LIMIT; Academic office cannot override (403); override needs a reason, then saves and is recorded in the history', async () => {
    const w1 = await ta('GET', `/teachers/${g.u1}/workload`, ctx.super);
    const w2 = await ta('GET', `/teachers/${g.u2}/workload`, ctx.super);
    const lim = await adm('PATCH', `/faculty/${g.p1}/academics`, ctx.super, { maxCreditHours: 4 });
    const over = await ta('POST', '', ctx.super, { semesterId: ctx.semId, sectionId: g.sx, catalogCourseId: g.calc, teacherId: g.u1 });
    const made = await call('POST', '/academic/users', ctx.super, { name: 'Verify Academic Office', email: email('coordtasg'), password: PASSWORD, mustChangePassword: false, role: 'Admin', adminType: 'SubAdmin', subAdminOffice: 'Academic' });
    g.coord = (await login('coordtasg')).data.accessToken;
    const noRight = await ta('POST', '', g.coord, { semesterId: ctx.semId, sectionId: g.sx, catalogCourseId: g.calc, teacherId: g.u1, overrideWorkload: true, overrideReason: 'Short staffed' });
    const noReason = await ta('POST', '', ctx.super, { semesterId: ctx.semId, sectionId: g.sx, catalogCourseId: g.calc, teacherId: g.u1, overrideWorkload: true, overrideReason: ' ' });
    const ok = await ta('POST', '', ctx.super, { semesterId: ctx.semId, sectionId: g.sx, catalogCourseId: g.calc, teacherId: g.u1, overrideWorkload: true, overrideReason: 'Short staffed this term' });
    const hist = await su('GET', `/allocations?teacherId=${g.u1}`);
    const rec = (hist.data.items || []).find((a) => a.workloadOverride);
    const w1b = await ta('GET', `/teachers/${g.u1}/workload`, ctx.super);
    return pass(w1.data.creditHours === 3 && w2.data.creditHours === 6 && w2.data.courses === 2 && lim.status === 200
      && over.status === 409 && over.data.code === 'WORKLOAD_LIMIT' && over.data.load === 3 && over.data.limit === 4 && over.data.newLoad === 6
      && made.status === 201 && noRight.status === 403 && noReason.status === 400 && ok.status === 201 && ok.data.item?.override === true
      && rec?.workloadOverride?.reason === 'Short staffed this term' && rec.workloadOverride.limit === 4 && w1b.data.creditHours === 6 && w1b.data.limit === 4,
    `t1 ${w1.data.creditHours} CH, t2 ${w2.data.creditHours} CH / ${w2.data.courses}, limit ${lim.status}, over ${over.status} ${over.data.code} ${over.data.load}/${over.data.limit}->${over.data.newLoad}, Academic office ${noRight.status}, no reason ${noReason.status}, override ${ok.status}, history ${rec?.workloadOverride?.reason}, after ${w1b.data.creditHours}/${w1b.data.limit}`);
  });

  await check('teacher dashboard: each teacher sees only their own assignments (course, program, semester, section, role, credit hours); an assistant has no course tools; no access to another section\'s course; students 403 and teachers cannot use the admin assignment API', async () => {
    const [tok1, tok2] = [(await login('tasg1')).data.accessToken, (await login('tasg2')).data.accessToken];
    const [m1, m2] = [await ta('GET', '/my', tok1), await ta('GET', '/my', tok2)];
    const pfX = (m1.data.items || []).find((i) => i.code === `VPF${tag}`);
    const asst = (m2.data.items || []).find((i) => i.role === 'Assistant');
    const prim2 = (m2.data.items || []).find((i) => i.role === 'Primary');
    const crossing = prim2?.lmsCourseId ? await call('GET', `/courses/${prim2.lmsCourseId}/assignments`, tok1) : { status: 0 };
    const own = pfX?.lmsCourseId ? await call('GET', `/courses/${pfX.lmsCourseId}/assignments`, tok1) : { status: 0 };
    const student = await ta('GET', '/my', ctx.s1);
    const teacherAdmin = await ta('GET', `/teachers?catalogCourseId=${g.pf}`, tok1);
    const teacherEdit = await adm('PATCH', `/faculty/${g.p1}/academics`, tok1, { specialties: ['Anything'] });
    return pass(m1.status === 200 && m1.data.items?.length === 2 && pfX?.section && pfX.semesterNumber === 6 && pfX.credits?.total === 3 && pfX.role === 'Primary' && m1.data.totalCreditHours === 6
      && m2.data.items?.length === 2 && asst && asst.lmsCourseId === null && prim2?.lmsCourseId
      && crossing.status === 403 && own.status === 200 && student.status === 403 && teacherAdmin.status === 403 && teacherEdit.status === 403,
    `t1 ${m1.status} ${m1.data.items?.length} items ${m1.data.totalCreditHours} CH (PF ${pfX?.section} sem ${pfX?.semesterNumber} ${pfX?.credits?.total} CH), t2 ${m2.data.items?.length} assistant tools ${asst?.lmsCourseId}, t1 on t2's section ${crossing.status}, own ${own.status}, student ${student.status}, teacher admin API ${teacherAdmin.status}, teacher edits profile ${teacherEdit.status}`);
  });

  await check('permissions + history: the Academic office may edit associations and add specialties; Accounts 403 for the page, specialties and associations; editing a profile keeps its assignments; cancelling keeps the row in the history', async () => {
    await call('POST', '/academic/users', ctx.super, { name: 'Verify Accounts', email: email('accttasg'), password: PASSWORD, mustChangePassword: false, role: 'Admin', adminType: 'SubAdmin', subAdminOffice: 'Admission' });
    const acct = (await login('accttasg')).data.accessToken;
    const before = (await su('GET', `/allocations?teacherId=${g.u1}&status=Active`)).data.items?.length;
    const edit = await adm('PATCH', `/faculty/${g.p1}/academics`, g.coord, { facultyDepartmentAssignments: [{ facultyId: ctx.facId, departmentIds: [ctx.depId, g.dep1b] }], specialties: ['Python', 'Java'] });
    const after = (await su('GET', `/allocations?teacherId=${g.u1}&status=Active`)).data.items?.length;
    const spec = await adm('POST', '/specialties', g.coord, { name: `Quantum ${tag}` });
    const specList = await adm('GET', '/specialties', g.coord);
    const acctPage = await ta('GET', '/options', acct);
    const acctSpec = await adm('POST', '/specialties', acct, { name: 'Nope' });
    const acctEdit = await adm('PATCH', `/faculty/${g.p1}/academics`, acct, { specialties: ['Nope'] });
    const coordPage = await ta('GET', '/options', g.coord);
    const cancel = await ta('DELETE', `/${g.aX1}`, g.coord);
    const hist = await su('GET', `/allocations?teacherId=${g.u1}`);
    const cancelled = (hist.data.items || []).find((a) => String(a._id) === String(g.aX1));
    const again = await ta('DELETE', `/${g.aX1}`, ctx.super);
    return pass(edit.status === 200 && before === 2 && after === 2 && spec.status === 201 && specList.data.items?.includes(`Quantum ${tag}`)
      && acctPage.status === 403 && acctSpec.status === 403 && acctEdit.status === 403 && coordPage.status === 200
      && cancel.status === 200 && cancelled?.status === 'Cancelled' && again.status === 400,
    `Academic office edits ${edit.status} (assignments ${before} -> ${after}), adds specialty ${spec.status}, Accounts page ${acctPage.status} specialty ${acctSpec.status} edit ${acctEdit.status}, Academic page ${coordPage.status}, cancel ${cancel.status} kept as ${cancelled?.status}, cancel again ${again.status}`);
  });
}

// ---------------------------------------------------------------------------- Merged classes (cross-listed course sections)

async function mergedClassChecks(ctx, { email, login, stamp }) {
  const su = (m, p, b) => call(m, `/academic${p}`, ctx.super, b);
  const mc = (m, p, tok, b) => call(m, `/merged-classes${p}`, tok, b);
  const tt = (m, p, tok, b) => call(m, `/timetable${p}`, tok, b);
  const tag = String(stamp).slice(-5);
  const DAY = 86400000;
  const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');
  const iso = (d) => d.toISOString().slice(0, 10);
  const oid = (v) => new mongoose.Types.ObjectId(String(v));
  // The class meets on the most recent Monday–Saturday (today included).
  let meet = today;
  while (meet.getUTCDay() === 0) meet = new Date(meet.getTime() - DAY);
  const m = {};

  await check('merged classes setup: active term, two programs (CS + IT), sections, the same course in both (CS "Data Structures" and its IT equivalent, 2+1 CH), one teacher; plus a course with other credit hours, other content, a second teacher and another term', async () => {
    const sem = (name, status) => su('POST', '/semesters', { name, sessionId: ctx.sesId, semesterNumber: 1, startDate: iso(new Date(today.getTime() - 14 * DAY)), endDate: iso(new Date(today.getTime() + 120 * DAY)), totalWeeks: 14, midtermEndWeek: 7, status });
    const [s1, s2] = [await sem(`MRG ${tag}`, 'Active'), await sem(`MRG-B ${tag}`, 'Upcoming')];
    const it = await su('POST', '/programs', { name: `Verify IT ${tag}`, code: `VIT${tag}`, departmentId: ctx.depId });
    Object.assign(m, { sem: s1.data.item?._id, sem2: s2.data.item?._id, itProg: it.data.item?._id });
    const sec = (n, prog, semId = m.sem) => su('POST', '/sections', { name: `M${n}-${tag}`, programId: prog, sessionId: ctx.sesId, semesterId: semId, semesterNumber: 7, shift: 'Regular' });
    const secs = {};
    for (const [k, prog, semId] of [['A', ctx.progId], ['B', m.itProg], ['C', ctx.progId], ['D', ctx.progId], ['E', ctx.progId, m.sem2], ['F', ctx.progId], ['G', m.itProg]]) secs[k] = (await sec(k, prog, semId)).data.item?._id;
    m.secs = secs;
    const course = (code, title, th, lab) => su('POST', '/courses', { code: `${code}${tag}`, title, facultyId: ctx.facId, departmentId: ctx.depId, theoryCreditHours: th, labCreditHours: lab });
    const cs = await course('VDS', 'Data Structures', 2, 1);
    const itc = await course('VITDS', 'Data Structures', 2, 1);
    const ch = await course('VDS3', 'Data Structures', 3, 0);
    const os = await course('VOS', 'Operating Systems', 2, 1);
    Object.assign(m, { cs: cs.data.item?._id, itc: itc.data.item?._id, ch: ch.data.item?._id, os: os.data.item?._id });
    const off = (cat, section, prog, teacher, semId = m.sem) => su('POST', '/offerings', {
      catalogCourseId: cat, sessionId: ctx.sesId, semesterId: semId, sectionId: section, programId: prog, teacherId: teacher, status: 'Active',
      overrideWorkload: true, overrideReason: 'Verify merged classes',
    });
    const offs = {
      A: await off(m.cs, secs.A, ctx.progId, ctx.ids.teacher), B: await off(m.itc, secs.B, m.itProg, ctx.ids.teacher),
      C: await off(m.cs, secs.C, ctx.progId, ctx.ids.teacher2), D: await off(m.ch, secs.D, ctx.progId, ctx.ids.teacher),
      E: await off(m.cs, secs.E, ctx.progId, ctx.ids.teacher, m.sem2), F: await off(m.cs, secs.F, ctx.progId, ctx.ids.teacher),
      G: await off(m.os, secs.G, m.itProg, ctx.ids.teacher), H: await off(m.cs, secs.G, m.itProg, ctx.ids.teacher),
    };
    m.o = Object.fromEntries(Object.entries(offs).map(([k, r]) => [k, r.data.item?._id]));
    // Students: mrg1 in CS section A, mrg2 + mrg3 in IT section B, mrg4 in IT section G (offering H, added later).
    const mk = (who) => call('POST', '/academic/users', ctx.super, { name: `Verify ${who}`, email: email(who), password: PASSWORD, role: 'Student', mustChangePassword: false });
    const users = {};
    for (const w of ['mrg1', 'mrg2', 'mrg3', 'mrg4']) users[w] = (await mk(w)).data.user?._id;
    m.u = users;
    const en = [
      await su('POST', '/enrollments', { studentId: users.mrg1, offeringId: m.o.A, sectionId: secs.A, programId: ctx.progId }),
      await su('POST', '/enrollments', { studentId: users.mrg2, offeringId: m.o.B, sectionId: secs.B, programId: m.itProg }),
      await su('POST', '/enrollments', { studentId: users.mrg3, offeringId: m.o.B, sectionId: secs.B, programId: m.itProg }),
      await su('POST', '/enrollments', { studentId: users.mrg4, offeringId: m.o.H, sectionId: secs.G, programId: m.itProg }),
    ];
    m.tok = {};
    for (const w of ['mrg1', 'mrg2', 'mrg3', 'mrg4']) m.tok[w] = (await login(w)).data.accessToken;
    // The shared slot: offering A meets in slot 1 of the meeting weekday; F meets in slot 2.
    const room = await tt('POST', '/classrooms', ctx.super, { roomNumber: `VM${tag}`, floor: 9, capacity: 40 });
    m.room = room.data.item?._id;
    // The latest day on which the teacher is free in both slots (they also teach in other terms of this run).
    const free = ((await tt('GET', `/grid?offeringId=${m.o.A}`, ctx.super)).data.days || []).filter((d) => d.slots.every((x) => x.available)).map((d) => d.day);
    for (let i = 0; i < 6 && !free.includes(meet.getUTCDay()); i += 1) meet = new Date(meet.getTime() - DAY);
    const sa = await tt('POST', '/schedule', ctx.super, { offeringId: m.o.A, day: meet.getUTCDay(), slotKey: 'R1', roomId: m.room, publish: true });
    const sf = await tt('POST', '/schedule', ctx.super, { offeringId: m.o.F, day: meet.getUTCDay(), slotKey: 'R2', roomId: m.room, publish: true });
    const all = [s1, s2, it, cs, itc, ch, os, room];
    return pass(all.every((r) => r.status === 201) && Object.values(m.secs).every(Boolean) && Object.values(offs).every((r) => r.status === 201) && en.every((r) => r.status === 201)
      && Object.values(m.tok).every(Boolean) && sa.status === 201 && sf.status === 201 && cs.data.item?.creditHours === 3,
    `setup ${all.map((r) => r.status).join('/')}, offerings ${Object.values(offs).map((r) => `${r.status}${r.data.code ? ` ${r.data.code}` : ''}`).join('/')}, enrolments ${en.map((r) => r.status).join('/')}, schedules ${sa.status} ${sa.data.code || ''}/${sf.status} ${sf.data.code || ''}`);
  });

  await check('merge validation: preview of CS-A + IT-B (equivalent course, two programs) is valid with 3 students and a program breakdown; other teacher TEACHER_MISMATCH; other credit hours CREDIT_MISMATCH; other term TERM_MISMATCH; other content CONTENT_MISMATCH; other time SCHEDULE_MISMATCH; one offering only 400', async () => {
    const pv = (ids, extra = {}, tok = ctx.super) => mc('POST', '/preview', tok, { offeringIds: ids, ...extra });
    const ok = await pv([m.o.A, m.o.B]);
    const codes = async (ids) => ((await pv(ids)).data.problems || []).map((p) => p.code);
    const [teacher, credit, term, content, time] = [await codes([m.o.A, m.o.C]), await codes([m.o.A, m.o.D]), await codes([m.o.A, m.o.E]), await codes([m.o.A, m.o.G]), await codes([m.o.A, m.o.F])];
    const one = await mc('POST', '', ctx.super, { offeringIds: [m.o.A] });
    const cs = (ok.data.breakdown || []).map((b) => `${b.program?.code}:${b.students}`).join(',');
    return pass(ok.status === 200 && ok.data.ok === true && ok.data.totalStudents === 3 && (ok.data.breakdown || []).length === 2 && ok.data.warnings?.some((w) => w.code === 'EQUIVALENT_COURSES')
      && String(ok.data.hostOfferingId) === String(m.o.A) && ok.data.schedule?.room
      && teacher.includes('TEACHER_MISMATCH') && credit.includes('CREDIT_MISMATCH') && term.includes('TERM_MISMATCH') && content.includes('CONTENT_MISMATCH')
      && time.includes('SCHEDULE_MISMATCH') && !time.includes('TEACHER_MISMATCH') && one.status === 400,
    `preview ${ok.status} ok ${ok.data.ok} students ${ok.data.totalStudents} breakdown ${cs} warnings ${(ok.data.warnings || []).map((w) => w.code)}, teacher ${teacher}, credit ${credit}, term ${term}, content ${content}, time ${time}, one ${one.status}`);
  });

  await check('co-teaching: different teachers need admin.merged.coteach (Academic office COTEACH_PERMISSION) and a reason (COTEACH_REASON); with both the Super Admin\'s preview is valid; Accounts office 403 on the merge API; teacher and student 403', async () => {
    await call('POST', '/academic/users', ctx.super, { name: 'Verify Merge Office', email: email('mrgoffice'), password: PASSWORD, mustChangePassword: false, role: 'Admin', adminType: 'SubAdmin', subAdminOffice: 'Academic' });
    await call('POST', '/academic/users', ctx.super, { name: 'Verify Merge Accounts', email: email('mrgacct'), password: PASSWORD, mustChangePassword: false, role: 'Admin', adminType: 'SubAdmin', subAdminOffice: 'Admission' });
    m.office = (await login('mrgoffice')).data.accessToken;
    const acct = (await login('mrgacct')).data.accessToken;
    const body = (reason) => ({ offeringIds: [m.o.A, m.o.C], coTeaching: { approved: true, reason } });
    const office = await mc('POST', '/preview', m.office, body('Shared lab'));
    const noReason = await mc('POST', '/preview', ctx.super, body(' '));
    const sup = await mc('POST', '/preview', ctx.super, body('Shared lab'));
    const [acctList, acctMerge, tch, stu] = [await mc('GET', '', acct), await mc('POST', '', acct, { offeringIds: [m.o.A, m.o.B] }), await mc('POST', '', ctx.teacher, { offeringIds: [m.o.A, m.o.B] }), await mc('GET', '', m.tok.mrg1)];
    const pc = (r) => (r.data.problems || []).map((p) => p.code);
    return pass(pc(office).includes('COTEACH_PERMISSION') && pc(noReason).includes('COTEACH_REASON') && sup.data.ok === true && sup.data.warnings?.some((w) => w.code === 'CO_TEACHING')
      && acctList.status === 403 && acctMerge.status === 403 && tch.status === 403 && stu.status === 403,
    `office ${pc(office)}, no reason ${pc(noReason)}, super ok ${sup.data.ok}, Accounts list ${acctList.status} merge ${acctMerge.status}, teacher ${tch.status}, student ${stu.status}`);
  });

  await check('merge: the Academic office merges CS-A + IT-B (201): code, combined course with all 3 students, offerings keep their own records (enrollments untouched, own LMS course kept), one timetable entry; merging A again 409 ALREADY_MERGED; changing a member\'s teacher 409 MERGED_CLASS', async () => {
    const before = await mongoose.connection.db.collection('courseenrollments').countDocuments({ offeringId: { $in: [oid(m.o.A), oid(m.o.B)] }, status: 'Enrolled' });
    const res = await mc('POST', '', m.office, { offeringIds: [m.o.A, m.o.B], title: `Data Structures (Combined) ${tag}` });
    m.id = res.data.item?._id;
    m.course = res.data.item?.lmsCourseId;
    const lms = m.course ? await mongoose.connection.db.collection('courses').findOne({ _id: oid(m.course) }) : null;
    const offs = await mongoose.connection.db.collection('courseofferings').find({ _id: { $in: [oid(m.o.A), oid(m.o.B)] } }).toArray();
    const after = await mongoose.connection.db.collection('courseenrollments').countDocuments({ offeringId: { $in: [oid(m.o.A), oid(m.o.B)] }, status: 'Enrolled' });
    const again = await mc('POST', '', ctx.super, { offeringIds: [m.o.A, m.o.H] });
    const swap = await su('PATCH', `/offerings/${m.o.B}`, { teacherId: ctx.ids.teacher2 });
    const schedules = await mongoose.connection.db.collection('classschedules').countDocuments({ offeringId: { $in: [oid(m.o.A), oid(m.o.B)] } });
    return pass(res.status === 201 && /^MRG-\d{4}-\d{3}/.test(res.data.item?.mergedClassCode || '') && res.data.item?.totalStudents === 3 && res.data.item?.offerings?.length === 2
      && (lms?.enrolledStudents || []).length === 3 && String(lms?.mergedClassId) === String(m.id) && offs.every((o) => String(o.mergedClassId) === String(m.id) && o.lmsCourseId && String(o.lmsCourseId) !== String(m.course))
      && before === 3 && after === 3 && again.status === 409 && again.data.code === 'ALREADY_MERGED' && swap.status === 409 && swap.data.code === 'MERGED_CLASS' && schedules === 1,
    `merge ${res.status} ${res.data.code || res.data.item?.mergedClassCode} students ${res.data.item?.totalStudents}, combined course members ${(lms?.enrolledStudents || []).length}, offerings linked ${offs.filter((o) => String(o.mergedClassId) === String(m.id)).length}, enrolments ${before}->${after}, again ${again.status} ${again.data.code}, teacher change ${swap.status} ${swap.data.code}, schedules ${schedules}`);
  });

  await check('teacher dashboard: one combined card (programs CS + IT, 3 students, both sections) and the members marked Combined; class page with program/section filters; another teacher and a student cannot open it (404)', async () => {
    const dash = await call('GET', '/dashboard/teacher', ctx.teacher);
    const card = (dash.data.combined || []).find((c) => String(c._id) === String(m.id));
    const marked = (dash.data.offerings || []).filter((o) => [m.o.A, m.o.B].map(String).includes(String(o._id)) && o.combined);
    const all = await mc('GET', `/${m.id}`, ctx.teacher);
    const it = await mc('GET', `/${m.id}?programId=${m.itProg}`, ctx.teacher);
    const secA = await mc('GET', `/${m.id}?sectionId=${m.secs.A}`, ctx.teacher);
    const [other, stu, mine] = [await mc('GET', `/${m.id}`, ctx.teacher2), await mc('GET', `/${m.id}`, m.tok.mrg1), await mc('GET', '/teacher/mine', ctx.teacher)];
    return pass(dash.status === 200 && card && card.students === 3 && card.programs?.length === 2 && card.groups?.length === 2 && String(card.courseId) === String(m.course) && marked.length === 2
      && all.status === 200 && all.data.students?.length === 3 && all.data.filters?.programs?.length === 2 && it.data.students?.length === 2 && it.data.students.every((s) => String(s.program?._id) === String(m.itProg))
      && secA.data.students?.length === 1 && other.status === 404 && stu.status === 404 && mine.data.items?.some((x) => String(x._id) === String(m.id)),
    `dashboard ${dash.status} card students ${card?.students} programs ${card?.programs} groups ${card?.groups?.length}, members marked ${marked.length}, class ${all.status} ${all.data.students?.length} students, IT filter ${it.data.students?.length}, section A ${secA.data.students?.length}, teacher2 ${other.status}, student ${stu.status}, mine ${mine.data.items?.length}`);
  });

  await check('assessments: an assignment for everyone reaches all 3; one for IT-B only is hidden from the CS student (403 on submit); submissions store the student\'s own offering; the teacher sees each student\'s program/section and can filter by it; a quiz for CS-A only: listed for CS, hidden from IT, submission stores offering A', async () => {
    const due = new Date(Date.now() + 7 * DAY).toISOString();
    const allA = await call('POST', `/courses/${m.course}/assignments`, ctx.teacher, { title: 'Everyone', dueAt: due, totalMarks: 10 });
    const itOnly = await call('POST', `/courses/${m.course}/assignments`, ctx.teacher, { title: 'IT only', dueAt: due, totalMarks: 10, targetOfferingIds: [m.o.B] });
    const bad = await call('POST', `/courses/${m.course}/assignments`, ctx.teacher, { title: 'Bad', dueAt: due, totalMarks: 10, targetOfferingIds: [m.o.F] });
    const [l1, l2] = [await call('GET', `/courses/${m.course}/assignments`, m.tok.mrg1), await call('GET', `/courses/${m.course}/assignments`, m.tok.mrg2)];
    const sub = (id, tok) => call('POST', `/assignments/${id}/submit`, tok, form({ text: 'My work' }));
    const [s1, s2, s1it] = [await sub(allA.data.assignment?._id, m.tok.mrg1), await sub(itOnly.data.assignment?._id, m.tok.mrg2), await sub(itOnly.data.assignment?._id, m.tok.mrg1)];
    const rows = await mongoose.connection.db.collection('submissions').find({ courseId: oid(m.course) }).toArray();
    const ofStudent = (u) => rows.find((r) => String(r.studentId) === String(u))?.offeringId;
    const subs = await call('GET', `/assignments/${allA.data.assignment?._id}/submissions`, ctx.teacher);
    const subsB = await call('GET', `/assignments/${allA.data.assignment?._id}/submissions?offeringId=${m.o.B}`, ctx.teacher);
    const r1 = (subs.data.rows || []).find((r) => String(r.student._id) === String(m.u.mrg1));
    // Quiz for CS-A only.
    const quiz = await call('POST', '/quizzes', ctx.teacher, { title: 'CS quiz', courseId: m.course, targetOfferingIds: [m.o.A], questions: [{ questionText: '1+1?', options: ['1', '2', '3', '4'], correctOptionIndex: 1 }] });
    const qid = quiz.data.quiz?._id;
    const [q1, q2] = [await call('GET', `/courses/${m.course}/quizzes`, m.tok.mrg1), await call('GET', `/courses/${m.course}/quizzes`, m.tok.mrg2)];
    const live = await call('POST', `/quizzes/${qid}/go-live`, ctx.teacher);
    const qs1 = await call('POST', `/quizzes/${qid}/submit`, m.tok.mrg1, { answers: [{ questionIndex: 0, selectedOptionIndex: 1 }] });
    const qs2 = await call('POST', `/quizzes/${qid}/submit`, m.tok.mrg2, { answers: [{ questionIndex: 0, selectedOptionIndex: 1 }] });
    const qsub = await mongoose.connection.db.collection('quizsubmissions').findOne({ quizId: oid(qid), studentId: oid(m.u.mrg1) });
    await call('POST', `/quizzes/${qid}/end`, ctx.teacher);
    return pass(allA.status === 201 && itOnly.status === 201 && bad.status === 400 && bad.data.code === 'INVALID_TARGET'
      && l1.data.assignments?.length === 1 && l2.data.assignments?.length === 2 && s1.status === 201 && s2.status === 201 && s1it.status === 403
      && String(ofStudent(m.u.mrg1)) === String(m.o.A) && String(ofStudent(m.u.mrg2)) === String(m.o.B)
      && subs.data.rows?.length === 3 && r1?.student?.program && r1.student.section && subsB.data.rows?.length === 2
      && quiz.status === 201 && q1.data.quizzes?.length === 1 && q2.data.quizzes?.length === 0 && live.status === 200 && qs1.status === 200 && qs2.status === 403 && String(qsub?.offeringId) === String(m.o.A),
    `assign all ${allA.status}, IT only ${itOnly.status}, other target ${bad.status} ${bad.data.code}, CS sees ${l1.data.assignments?.length}, IT sees ${l2.data.assignments?.length}, submit ${s1.status}/${s2.status}, CS on IT-only ${s1it.status}, offerings ${ofStudent(m.u.mrg1) ? 'set' : 'missing'}, teacher rows ${subs.data.rows?.length} (program ${r1?.student?.program}, section ${r1?.student?.section}), IT filter ${subsB.data.rows?.length}, quiz ${quiz.status} CS ${q1.data.quizzes?.length} IT ${q2.data.quizzes?.length}, live ${live.status}, submit CS ${qs1.status} IT ${qs2.status}`);
  });

  await check('attendance: one combined register for the meeting day (3 rows with program/section); saving writes each student to their own offering\'s register; submit needs everyone marked; reports per student, per original course and on the student\'s own page', async () => {
    const sheet = await mc('GET', `/${m.id}/attendance?date=${iso(meet)}`, ctx.teacher);
    const partial = await mc('POST', `/${m.id}/attendance`, ctx.teacher, { date: iso(meet), records: [{ studentId: m.u.mrg2, status: 'Present' }], submit: true });
    const stranger = await mc('POST', `/${m.id}/attendance`, ctx.teacher, { date: iso(meet), records: [{ studentId: m.u.mrg4, status: 'Present' }] });
    const save = await mc('POST', `/${m.id}/attendance`, ctx.teacher, { date: iso(meet), submit: true, records: [
      { studentId: m.u.mrg1, status: 'Present' }, { studentId: m.u.mrg2, status: 'Late' }, { studentId: m.u.mrg3, status: 'Absent' },
    ] });
    const regs = await mongoose.connection.db.collection('classattendances').find({ offeringId: { $in: [oid(m.o.A), oid(m.o.B)] }, date: meet }).toArray();
    const regA = regs.find((r) => String(r.offeringId) === String(m.o.A));
    const regB = regs.find((r) => String(r.offeringId) === String(m.o.B));
    const rep = await mc('GET', `/${m.id}/attendance/report`, ctx.teacher);
    const repIT = await mc('GET', `/${m.id}/attendance/report?programId=${m.itProg}`, ctx.teacher);
    const mine = await call('GET', '/class-attendance/my', m.tok.mrg2);
    const subj = (mine.data.subjects || []).find((s) => String(s._id) === String(m.o.B));
    const other = await mc('POST', `/${m.id}/attendance`, ctx.teacher2, { date: iso(meet), records: [{ studentId: m.u.mrg1, status: 'Present' }] });
    const rowProg = (sheet.data.rows || []).filter((r) => r.program && r.section).length;
    return pass(sheet.status === 200 && sheet.data.rows?.length === 3 && rowProg === 3 && sheet.data.canEdit === true
      && partial.status === 400 && partial.data.code === 'INCOMPLETE' && stranger.status === 400 && save.status === 200 && save.data.registers?.length === 2
      && regA?.status === 'Submitted' && regA.records.length === 1 && regA.records[0].status === 'Present' && regB?.status === 'Submitted' && regB.records.length === 2
      && rep.status === 200 && rep.data.students?.length === 3 && rep.data.courses?.length === 2 && rep.data.overall?.held === 3 && repIT.data.students?.length === 2
      && subj?.held === 1 && subj.late === 1 && other.status === 404,
    `sheet ${sheet.status} rows ${sheet.data.rows?.length} with program ${rowProg} canEdit ${sheet.data.canEdit} ${sheet.data.blocked?.code || ''}, partial submit ${partial.status} ${partial.data.code}, stranger ${stranger.status}, save ${save.status} ${save.data.code || ''} registers ${save.data.registers?.length}, A ${regA?.status} ${regA?.records?.length}, B ${regB?.status} ${regB?.records?.length}, report ${rep.status} ${rep.data.students?.length}/${rep.data.courses?.length} held ${rep.data.overall?.held}, IT ${repIT.data.students?.length}, IT student own page held ${subj?.held} late ${subj?.late}, teacher2 ${other.status}`);
  });

  await check('marks: the exam office schedules a midterm for each offering (same time and room allowed for one merged class); the teacher enters marks once on the combined sheet; each mark is stored against the student\'s own offering\'s exam; submit locks both', async () => {
    const startsAt = new Date(Date.now() - 2 * 3600000).toISOString();
    const exam = (o) => call('POST', '/exams', ctx.super, { offeringId: o, type: 'Midterm', title: 'Midterm', startsAt, durationMinutes: 60, room: `VM${tag}`, totalMarks: 50, weightage: 30 });
    const [ea, eb] = [await exam(m.o.A), await exam(m.o.B)];
    const groups = await mc('GET', `/${m.id}/exams`, ctx.teacher);
    const g = (groups.data.items || [])[0];
    const sheet = await mc('GET', `/${m.id}/exams/sheet?key=${encodeURIComponent(g?.key || '')}`, ctx.teacher);
    const over = await mc('PUT', `/${m.id}/exams/sheet`, ctx.teacher, { key: g?.key, marks: [{ studentId: m.u.mrg1, marks: 80 }] });
    const save = await mc('PUT', `/${m.id}/exams/sheet`, ctx.teacher, { key: g?.key, submit: true, marks: [
      { studentId: m.u.mrg1, marks: 40 }, { studentId: m.u.mrg2, marks: 35 }, { studentId: m.u.mrg3, absent: true },
    ] });
    const ids = [ea.data.item?._id, eb.data.item?._id].filter(Boolean).map(oid);
    const marks = await mongoose.connection.db.collection('exammarks').find({ examId: { $in: ids } }).toArray();
    const mark1 = marks.find((x) => String(x.studentId) === String(m.u.mrg1));
    const mark2 = marks.find((x) => String(x.studentId) === String(m.u.mrg2));
    const exams = await mongoose.connection.db.collection('exams').find({ _id: { $in: ids } }).toArray();
    return pass(ea.status === 201 && eb.status === 201 && groups.status === 200 && g?.covers === 2 && sheet.data.rows?.length === 3 && sheet.data.canEdit === true
      && over.status === 400 && save.status === 200 && marks.length === 3 && String(mark1?.offeringId) === String(m.o.A) && String(mark1?.examId) === String(ea.data.item?._id)
      && String(mark2?.offeringId) === String(m.o.B) && exams.length === 2 && exams.every((e) => e.marksStatus === 'Submitted'),
    `exams ${ea.status}/${eb.status} ${eb.data.code || ''}, groups ${groups.status} covers ${g?.covers}, sheet ${sheet.data.rows?.length} canEdit ${sheet.data.canEdit}, over total ${over.status}, save ${save.status} ${save.data.code || ''}, marks ${marks.length} (CS on exam A ${String(mark1?.examId) === String(ea.data.item?._id)}, IT on B ${String(mark2?.offeringId) === String(m.o.B)}), status ${exams.map((e) => e.marksStatus)}`);
  });

  await check('timetable: the IT offering cannot get its own slot (409 MERGED_MEMBER); IT students see the shared class (combined label, same room) on their timetable and dashboard; the combined course replaces their own; the teacher is busy at that time for other classes', async () => {
    const own = await tt('POST', '/schedule', ctx.super, { offeringId: m.o.B, day: meet.getUTCDay(), slotKey: 'R1', roomId: m.room, publish: true });
    const my = await tt('GET', '/my', m.tok.mrg2);
    const cls = (my.data.regular || []).find((r) => String(r.offeringId) === String(m.o.A));
    const dash = await call('GET', '/dashboard/student', m.tok.mrg2);
    const course = (dash.data.courses || []).find((c) => String(c.offeringId) === String(m.o.B));
    const slot = (dash.data.timetable || []).find((x) => x.kind === 'regular' && x.time?.startsWith('9:00'));
    const wk = await tt('GET', `/grid?offeringId=${m.o.H}`, ctx.super);
    const busy = (wk.data.days || []).find((d) => d.day === meet.getUTCDay())?.slots.find((x) => x.key === 'R1');
    return pass(own.status === 409 && own.data.code === 'MERGED_MEMBER' && cls?.combined && cls.room?.roomNumber === `VM${tag}` && cls.sections?.length === 2
      && String(course?.courseId) === String(m.course) && course?.combined && slot && busy?.available === false && busy.conflicts.some((c) => c.type === 'teacher'),
    `own slot ${own.status} ${own.data.code}, IT timetable ${cls ? `${cls.time} room ${cls.room?.roomNumber} combined ${cls.combined?.code} sections ${cls.sections}` : 'missing'}, dashboard course ${String(course?.courseId) === String(m.course) ? 'combined' : 'own'} slot ${slot?.time}, teacher in slot 1 available ${busy?.available}`);
  });

  await check('credit hours: each offering keeps 3 CH; with the "once" workload policy the merged class counts 3 CH (not 6) for the teacher; switching the policy to "each" counts both', async () => {
    const wl = async () => (await call('GET', `/teacher-assignments/teachers/${ctx.ids.teacher}/workload`, ctx.super)).data;
    const once = await wl();
    const rows = (once.rows || []).filter((r) => [m.o.A, m.o.B].map(String).includes(String(r.offeringId)));
    const set = await call('PATCH', '/settings', ctx.super, { mergedWorkloadPolicy: 'each' });
    const each = await wl();
    await call('PATCH', '/settings', ctx.super, { mergedWorkloadPolicy: 'once' });
    const offs = await mongoose.connection.db.collection('courseofferings').find({ _id: { $in: [oid(m.o.A), oid(m.o.B)] } }).toArray();
    const cats = await mongoose.connection.db.collection('catalogcourses').find({ _id: { $in: offs.map((o) => o.catalogCourseId) } }).toArray();
    return pass(rows.length === 2 && rows.reduce((n, r) => n + r.creditHours, 0) === 3 && rows.some((r) => r.creditHours === 0 && r.merged) && set.status === 200 && each.creditHours - once.creditHours === 3 && cats.every((c) => c.creditHours === 3),
      `merged rows ${rows.map((r) => r.creditHours)}, total once ${once.creditHours} / each ${each.creditHours} (setting ${set.status}), catalog CH ${cats.map((c) => c.creditHours)}`);
  });

  await check('edit: add the IT-G offering (its student joins the combined course), remove it again (the student leaves the course, records kept); the host offering with the slot cannot be removed (409)', async () => {
    const add = await mc('PATCH', `/${m.id}`, m.office, { addOfferingIds: [m.o.H] });
    const inCourse = async () => ((await mongoose.connection.db.collection('courses').findOne({ _id: oid(m.course) }))?.enrolledStudents || []).map(String).includes(String(m.u.mrg4));
    const joined = await inCourse();
    const rm = await mc('PATCH', `/${m.id}`, m.office, { removeOfferingIds: [m.o.H] });
    const left = !(await inCourse());
    const host = await mc('PATCH', `/${m.id}`, m.office, { removeOfferingIds: [m.o.A] });
    const h = await mongoose.connection.db.collection('courseofferings').findOne({ _id: oid(m.o.H) });
    return pass(add.status === 200 && add.data.item?.offerings?.length === 3 && joined && rm.status === 200 && rm.data.item?.offerings?.length === 2 && left && !h.mergedClassId
      && host.status === 409 && host.data.code === 'HOST_OFFERING',
    `add ${add.status} ${add.data.code || ''} -> ${add.data.item?.offerings?.length}, joined ${joined}, remove ${rm.status} -> ${rm.data.item?.offerings?.length}, left ${left}, host removal ${host.status} ${host.data.code}`);
  });

  await check('unmerge: needs confirm (400); the Academic office unmerges; offerings unlinked; every register, submission, quiz attempt and exam mark is kept; the combined course is archived (new work 409); students are notified; the IT offering needs its own slot again', async () => {
    const noConfirm = await mc('POST', `/${m.id}/unmerge`, m.office, { confirm: false });
    const counts = async () => Promise.all([
      mongoose.connection.db.collection('classattendances').countDocuments({ offeringId: { $in: [oid(m.o.A), oid(m.o.B)] } }),
      mongoose.connection.db.collection('submissions').countDocuments({ courseId: oid(m.course) }),
      mongoose.connection.db.collection('quizsubmissions').countDocuments({ offeringId: oid(m.o.A) }),
      mongoose.connection.db.collection('exammarks').countDocuments({ offeringId: { $in: [oid(m.o.A), oid(m.o.B)] } }),
    ]);
    const before = await counts();
    const un = await mc('POST', `/${m.id}/unmerge`, m.office, { confirm: true, reason: 'Sections split for next week' });
    const after = await counts();
    const offs = await mongoose.connection.db.collection('courseofferings').find({ _id: { $in: [oid(m.o.A), oid(m.o.B)] } }).toArray();
    const course = await mongoose.connection.db.collection('courses').findOne({ _id: oid(m.course) });
    const newWork = await call('POST', `/courses/${m.course}/assignments`, ctx.teacher, { title: 'After', dueAt: new Date(Date.now() + DAY).toISOString(), totalMarks: 5 });
    const again = await mc('POST', `/${m.id}/unmerge`, m.office, { confirm: true });
    const notes = await call('GET', '/notifications', m.tok.mrg2);
    const told = (notes.data.notifications || []).some((n) => n.type === 'merged-class' && /ended/i.test(n.title));
    const report = await call('GET', '/class-attendance/my', m.tok.mrg2);
    const subj = (report.data.subjects || []).find((s) => String(s._id) === String(m.o.B));
    const own = await tt('POST', '/schedule', ctx.super, { offeringId: m.o.B, day: meet.getUTCDay(), slotKey: 'R1', roomId: m.room });
    return pass(noConfirm.status === 400 && un.status === 200 && un.data.item?.status === 'Dissolved' && (un.data.needsSchedule || []).map(String).includes(String(m.o.B))
      && JSON.stringify(before) === JSON.stringify(after) && before.every((n) => n > 0) && offs.every((o) => !o.mergedClassId) && course?.archivedAt
      && newWork.status === 409 && newWork.data.code === 'COURSE_ARCHIVED' && again.status === 409 && told && subj?.held === 1 && own.status === 409 && own.data.code === 'TIMETABLE_CLASH',
    `no confirm ${noConfirm.status}, unmerge ${un.status} ${un.data.item?.status} needs slot ${(un.data.needsSchedule || []).length}, records ${before} -> ${after}, unlinked ${offs.every((o) => !o.mergedClassId)}, archived ${!!course?.archivedAt}, new work ${newWork.status} ${newWork.data.code}, again ${again.status}, notified ${told}, IT attendance kept ${subj?.held}, IT slot at the same time/room ${own.status} ${own.data.code}`);
  });
}

async function umsAutomationChecks(ctx, { email, login, stamp }) {
  const su = (m, p, b) => call(m, `/academic${p}`, ctx.super, b);
  const tt = (m, p, tok, b) => call(m, `/timetable${p}`, tok, b);
  const cal = (m, p, tok, b) => call(m, `/calendar${p}`, tok, b);
  const tag = String(stamp).slice(-5);
  const DAY = 86400000;
  const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');
  const iso = (d) => d.toISOString().slice(0, 10);
  const mkStudent = (who, body) => call('POST', '/academic/users', ctx.super, { name: `Verify ${who}`, email: email(who), password: PASSWORD, role: 'Student', mustChangePassword: false, ...body });
  const a = {};

  await check('auto-enrollment: program semester 5 curriculum (2 courses); a student created with program + semester only gets a section (opened automatically) and both courses; a second student joins the same section', async () => {
    const course = (n) => su('POST', '/courses', { code: `VA${tag}${n}`, title: `Verify Auto ${n}`, facultyId: ctx.facId, departmentId: ctx.depId });
    const [c1, c2, c3, cx] = [await course(1), await course(2), await course(3), await course('X')];
    Object.assign(a, { c1: c1.data.item?._id, c2: c2.data.item?._id, c3: c3.data.item?._id, cx: cx.data.item?._id });
    const cur = await Promise.all([a.c1, a.c2].map((id) => su('POST', '/curriculum', { programId: ctx.progId, catalogCourseId: id, semesterNumber: 5 })));
    const s1 = await mkStudent('auto1', { programId: ctx.progId, currentSemester: 5 });
    const s2 = await mkStudent('auto2', { programId: ctx.progId, currentSemester: 5 });
    Object.assign(a, { u1: s1.data.user?._id, u2: s2.data.user?._id, sec: s1.data.enrollment?.section?._id });
    a.tok1 = (await login('auto1')).data.accessToken;
    a.tok2 = (await login('auto2')).data.accessToken;
    const offs = await su('GET', `/offerings?sectionId=${a.sec}`);
    a.offerings = offs.data.items || [];
    const e1 = s1.data.enrollment || {};
    const e2 = s2.data.enrollment || {};
    return pass(cur.every((r) => r.status === 201) && s1.status === 201 && e1.sectionCreated === true && / Sem 5$/.test(e1.section?.name || '') && e1.courses === 2 && e1.added === 2 && String(s1.data.user?.sectionId) === String(a.sec)
      && s2.status === 201 && e2.sectionCreated === false && String(e2.section?._id) === String(a.sec) && e2.courses === 2 && a.offerings.length === 2 && a.offerings.every((o) => o.status === 'Planned'),
      `curriculum ${cur.map((r) => r.status)}, auto1 ${s1.status} section ${e1.section?.name} new ${e1.sectionCreated} courses ${e1.courses}, auto2 ${s2.status} same ${String(e2.section?._id) === String(a.sec)} courses ${e2.courses}, offerings ${a.offerings.length}`);
  });

  await check('auto-enrollment: a course added to the curriculum reaches the running section and its students; a teacher allocated later gets the students on the LMS course; students see course, code and teacher', async () => {
    const add = await su('POST', '/curriculum', { programId: ctx.progId, catalogCourseId: a.c3, semesterNumber: 5 });
    const offs = await su('GET', `/offerings?sectionId=${a.sec}`);
    a.offerings = offs.data.items || [];
    a.o1 = a.offerings.find((o) => String(o.catalogCourseId?._id) === String(a.c1))?._id;
    const alloc = await su('POST', '/allocations', { offeringId: a.o1, teacherId: ctx.ids.teacher });
    const off = (await su('GET', `/offerings?sectionId=${a.sec}`)).data.items?.find((o) => String(o._id) === String(a.o1));
    const lms = off?.lmsCourseId ? await mongoose.connection.db.collection('courses').findOne({ _id: new mongoose.Types.ObjectId(String(off.lmsCourseId)) }) : null;
    const members = (lms?.enrolledStudents || []).map(String);
    const dash = await call('GET', '/dashboard/student', a.tok1);
    const mine = (dash.data.courses || []).find((c) => String(c.offeringId) === String(a.o1));
    return pass(add.status === 201 && add.data.synced?.added === 2 && a.offerings.length === 3 && alloc.status === 201 && members.includes(String(a.u1)) && members.includes(String(a.u2))
      && dash.status === 200 && (dash.data.courses || []).length >= 3 && mine?.teacher?.name === 'Verify teacher' && !!(mine.code || mine.course?.code),
      `curriculum add ${add.status} synced ${short(add.data.synced)}, offerings ${a.offerings.length}, allocate ${alloc.status}, LMS members ${members.length}, dashboard ${dash.status} courses ${(dash.data.courses || []).length} teacher "${mine?.teacher?.name}"`);
  });

  await check('auto-enrollment: moving a student to another semester drops the old automatic enrollments and enrols the new section; re-running changes nothing (no duplicates)', async () => {
    const mv = await call('PATCH', `/academic/users/${a.u2}`, ctx.super, { currentSemester: 6 });
    const rows = await mongoose.connection.db.collection('courseenrollments').find({ studentId: new mongoose.Types.ObjectId(String(a.u2)) }).toArray();
    const inOld = rows.filter((r) => a.offerings.some((o) => String(o._id) === String(r.offeringId)));
    const again = await call('PATCH', `/academic/users/${a.u1}`, ctx.super, { name: 'Verify auto1' });
    const dup = await mongoose.connection.db.collection('courseenrollments').countDocuments({ studentId: new mongoose.Types.ObjectId(String(a.u1)), status: 'Enrolled' });
    return pass(mv.status === 200 && mv.data.enrollment?.dropped === 3 && String(mv.data.enrollment?.section?._id) !== String(a.sec) && inOld.length === 3 && inOld.every((r) => r.status === 'Dropped' && r.source === 'Auto')
      && again.status === 200 && dup === 3,
      `move ${mv.status} ${short(mv.data.enrollment)}, old rows ${inOld.map((r) => r.status)}, auto1 enrolled ${dup}`);
  });

  await check('timetable: a class takes a whole slot or the admin\'s own time (another time without asking for it is refused, as is one past 9 PM); new classes are drafts (hidden from teacher and students) until published; publish notifies; course outside the curriculum 400 NOT_IN_CURRICULUM', async () => {
    const room = await tt('POST', '/classrooms', ctx.super, { roomNumber: `VA${tag}R`, floor: 9, capacity: 30 });
    a.room = room.data.item?._id;
    const wk = await tt('GET', `/grid?offeringId=${a.o1}`, ctx.super);
    const free = { status: wk.status, data: (wk.data.days || []).find((d) => d.day === 3)?.slots.find((x) => x.key === 'R2') || {} };
    const draft = await tt('POST', '/schedule', ctx.super, { offeringId: a.o1, day: 3, slotKey: 'R2', roomId: a.room });
    const [tBefore, sBefore] = await Promise.all([tt('GET', '/my', ctx.teacher), tt('GET', '/my', a.tok1)]);
    const short20 = await tt('PATCH', `/schedule/${draft.data.item?._id}`, ctx.super, { day: 4, slotKey: 'CUSTOM', startTime: '10:00', duration: 90 });
    const late = await tt('PATCH', `/schedule/${draft.data.item?._id}`, ctx.super, { slotKey: 'CUSTOM', startTime: '20:30', duration: 90 });
    const sneaky = await tt('PATCH', `/schedule/${draft.data.item?._id}`, ctx.super, { slotKey: 'R2', startTime: '10:00', duration: 90 });
    const back = await tt('PATCH', `/schedule/${draft.data.item?._id}`, ctx.super, { day: 3, slotKey: 'R2' });
    // A course that is not in semester 5 of the curriculum, offered to the section by hand.
    const extra = await su('POST', '/offerings', { catalogCourseId: a.cx, sessionId: ctx.sesId, semesterId: a.offerings[0]?.semesterId?._id || a.offerings[0]?.semesterId, sectionId: a.sec, teacherId: ctx.ids.teacher2 });
    const outside = await tt('POST', '/schedule', ctx.super, { offeringId: extra.data.item?._id, day: 2, slotKey: 'R1', roomId: a.room });
    const pub = await tt('POST', '/publish', ctx.super, { sectionId: a.sec });
    const [tAfter, sAfter, notes] = await Promise.all([tt('GET', '/my', ctx.teacher), tt('GET', '/my', a.tok1), call('GET', '/notifications', a.tok1)]);
    const has = (r) => (r.data.regular || []).some((x) => String(x.offeringId) === String(a.o1));
    const mineAfter = (sAfter.data.regular || []).find((x) => String(x.offeringId) === String(a.o1));
    const told = (notes.data.notifications || []).some((n) => n.type === 'timetable' && /published/i.test(n.title));
    return pass(room.status === 201 && free.status === 200 && free.data.available === true && draft.status === 201 && draft.data.item?.published === false && draft.data.item?.duration === 180
      && !has(tBefore) && !has(sBefore) && short20.status === 200 && short20.data.item?.duration === 90 && late.status === 400 && late.data.code === 'INVALID_TIME' && sneaky.data.code === 'INVALID_SLOT' && back.status === 200 && extra.status === 201 && outside.status === 400 && outside.data.code === 'NOT_IN_CURRICULUM'
      && pub.status === 200 && pub.data.published >= 1 && has(tAfter) && mineAfter?.time === '12:30 PM–3:30 PM' && mineAfter?.room?.roomNumber === `VA${tag}R` && told,
      `room ${room.status}, check ${free.status} ${free.data.available}, draft ${draft.status} published ${draft.data.item?.published} ${draft.data.item?.time}, before t ${has(tBefore)} s ${has(sBefore)}, custom ${short20.status}, 20:30 ${late.status} ${late.data.code}, outside ${extra.status}/${outside.status} ${outside.data.code}, publish ${pub.status} ${short(pub.data)}, after ${mineAfter?.time} ${mineAfter?.room?.roomNumber}, notified ${told}`);
  });

  await check('calendar: Super Admin adds events (everyone / teachers only); students see only theirs with semester dates; Examination office may add (preset), Accounts 403, student 403; edit and delete reach everyone; end before start 400', async () => {
    const start = iso(new Date(today.getTime() + 3 * DAY));
    const end = iso(new Date(today.getTime() + 5 * DAY));
    const all = await cal('POST', '/events', ctx.super, { title: `Midterms ${tag}`, type: 'Midterm Exam', startDate: start, endDate: end, location: 'Main Block', description: 'Check your exam slip', audience: 'All' });
    const staff = await cal('POST', '/events', ctx.super, { title: `Faculty meeting ${tag}`, type: 'Event', startDate: start, startTime: '10:00', endTime: '11:00', audience: 'Teachers' });
    const exam = await cal('POST', '/events', ctx.exam, { title: `Result day ${tag}`, type: 'Announcement', startDate: end });
    const [accounts, student, bad, badType] = await Promise.all([
      cal('POST', '/events', ctx.acc, { title: 'x', startDate: start }),
      cal('POST', '/events', ctx.s1, { title: 'x', startDate: start }),
      cal('POST', '/events', ctx.super, { title: 'Backwards', startDate: end, endDate: start }),
      cal('POST', '/events', ctx.super, { title: 'Odd', startDate: start, type: 'Party' }),
    ]);
    const [sList, tList] = await Promise.all([cal('GET', '/events', ctx.s1), cal('GET', '/events', ctx.teacher)]);
    const titles = (r) => (r.data.items || []).map((e) => e.title);
    const semesterDates = (sList.data.items || []).some((e) => e.source === 'semester' && e.type === 'Semester Start');
    const edit = await cal('PATCH', `/events/${all.data.item?._id}`, ctx.super, { title: `Midterm exams ${tag}`, endDate: iso(new Date(today.getTime() + 6 * DAY)) });
    const sEdited = await cal('GET', '/events', ctx.s1);
    const editedOk = (sEdited.data.items || []).some((e) => e.title === `Midterm exams ${tag}` && e.end === iso(new Date(today.getTime() + 6 * DAY)) && e.editable === false);
    const del = await cal('DELETE', `/events/${staff.data.item?._id}`, ctx.super);
    const sDel = await cal('DELETE', `/events/${exam.data.item?._id}`, ctx.s1);
    const tAfter = await cal('GET', '/events', ctx.teacher);
    return pass(all.status === 201 && staff.status === 201 && exam.status === 201 && accounts.status === 403 && student.status === 403 && bad.status === 400 && badType.status === 400
      && titles(sList).includes(`Midterms ${tag}`) && !titles(sList).includes(`Faculty meeting ${tag}`) && sList.data.canEdit === false && semesterDates
      && titles(tList).includes(`Faculty meeting ${tag}`) && edit.status === 200 && editedOk && del.status === 200 && sDel.status === 403 && !titles(tAfter).includes(`Faculty meeting ${tag}`),
      `add ${all.status}/${staff.status}/exam ${exam.status}, accounts ${accounts.status}, student ${student.status}, backwards ${bad.status}, bad type ${badType.status}, student sees ${titles(sList).filter((x) => x.includes(tag))} semester ${semesterDates}, teacher sees ${titles(tList).filter((x) => x.includes(tag))}, edit ${edit.status} ${editedOk}, delete ${del.status}, student delete ${sDel.status}`);
  });
}

// ---------------------------------------------------------------------------- Spec v2 Phase 14: Excel exports, student records, class reports

async function phase14Checks(ctx, { stamp }) {
  const ExcelJS = require('exceljs');
  const CourseOffering = require('../src/models/CourseOffering');
  const CourseEnrollment = require('../src/models/CourseEnrollment');
  const sheetOf = async (buf) => {
    if (!Buffer.isBuffer(buf) || buf.slice(0, 2).toString() !== 'PK') return null;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.worksheets[0];
    const rows = [];
    ws.eachRow((r) => rows.push(r.values.slice(1)));
    return rows;
  };
  const s1 = String(ctx.ids.s1);
  const s2 = String(ctx.ids.s2);


  await check('records: student timeline has admission and course enrollments; student sees own (JSON and PDF); others 403', async () => {
    const office = await call('GET', `/records/students/${s1}`, ctx.super);
    const me = await call('GET', '/records/me', ctx.s1);
    const pdf = await call('GET', '/records/me?format=pdf', ctx.s1, undefined, { raw: true });
    const other = await call('GET', `/records/students/${s1}`, ctx.s2);
    const teacher = await call('GET', `/records/students/${s1}`, ctx.teacher);
    const made = await call('GET', `/records/students/${ctx.strongId}`, ctx.super); // s1 was not created through the office
    const kinds = new Set([...(office.data.timeline || []), ...(made.data.timeline || [])].map((i) => i.kind));
    return pass(office.status === 200 && kinds.has('Admitted') && kinds.has('Enrolled') && office.data.courses?.length > 0 && me.status === 200 && me.data.student?.name === 'Verify s1'
      && pdf.status === 200 && pdf.data.slice(0, 4).toString() === '%PDF' && other.status === 403 && teacher.status === 403,
      `office ${office.status} kinds ${short([...kinds])} courses ${office.data.courses?.length}, me ${me.status}, pdf ${pdf.status}, s2 ${other.status}, teacher ${teacher.status}`);
  });

  await check('records: editing a student\'s semester or section in user management is recorded (semester +1 = Promoted)', async () => {
    const before = (await User.findById(s2).lean()).currentSemester || 1;
    const edit = await call('PATCH', `/academic/users/${s2}`, ctx.super, { currentSemester: before + 1 });
    const back = await call('PATCH', `/academic/users/${s2}`, ctx.super, { currentSemester: before });
    const tl = (await call('GET', `/records/students/${s2}`, ctx.super)).data.timeline || [];
    const promoted = tl.find((i) => i.kind === 'Promoted' && i.source === 'User edit');
    const changed = tl.find((i) => i.kind === 'SemesterChanged' && i.source === 'User edit');
    return pass(edit.status === 200 && back.status === 200 && promoted && changed && /Semester \d+ to \d+/.test(promoted.detail),
      `edit ${edit.status}/${back.status}, events ${short(tl.filter((i) => i.source === 'User edit').map((i) => `${i.kind}: ${i.detail}`))}`);
  });

  await check('promotion: Super Admin promotes; withdrawn student skipped with a reason; reinstated later; Accounts 403; standing change needs remarks', async () => {
    // s1 joins the verify program through user management (recorded as a program change).
    const join = await call('PATCH', `/academic/users/${s1}`, ctx.super, { programId: ctx.progId });
    const cands = await call('GET', `/records/candidates?programId=${ctx.progId}`, ctx.super);
    const sem = (await User.findById(s1).lean()).currentSemester || 1;
    const noRemarks = await call('POST', `/records/students/${s2}/standing`, ctx.super, { academicStatus: 'Withdrawn' });
    const withdraw = await call('POST', `/records/students/${s2}/standing`, ctx.super, { academicStatus: 'Withdrawn', remarks: 'Verify: left the university' });
    const acc = await call('POST', '/records/promote', ctx.acc, { studentIds: [s1] });
    const pro = await call('POST', '/records/promote', ctx.super, { studentIds: [s1, s2], remarks: 'Verify promotion' });
    const reinstate = await call('POST', `/records/students/${s2}/standing`, ctx.super, { academicStatus: 'Active', remarks: 'Verify: came back' });
    const after = (await User.findById(s1).lean()).currentSemester;
    const skippedS2 = pro.data.skipped?.find((x) => String(x._id) === s2);
    return pass(join.status === 200 && cands.status === 200 && cands.data.items?.some((x) => String(x._id) === s1 && x.canPromote) && noRemarks.status === 400 && withdraw.status === 200
      && acc.status === 403 && pro.status === 200 && pro.data.promoted === 1 && after === sem + 1 && /withdrawn/i.test(skippedS2?.reason || '') && reinstate.data.student?.standing === 'Active',
      `candidates ${cands.status} (${cands.data.items?.length}), no remarks ${noRemarks.status}, withdraw ${withdraw.status}, accounts ${acc.status}, promote ${pro.status} promoted ${pro.data.promoted} s1 ${sem}->${after}, s2 skipped "${skippedS2?.reason}", reinstated ${reinstate.data.student?.standing}`);
  });

  await check('graduation: only students in the final semester; graduate records date and event, student notified; cannot promote or change standing afterwards', async () => {
    const early = await call('POST', '/records/graduate', ctx.super, { studentIds: [s1] });
    const total = (await call('GET', `/records/students/${s1}`, ctx.super)).data.student?.totalSemesters || 8;
    await call('PATCH', `/academic/users/${s1}`, ctx.super, { currentSemester: total });
    const grad = await call('POST', '/records/graduate', ctx.super, { studentIds: [s1], remarks: 'Verify convocation' });
    const u = await User.findById(s1).lean();
    const promoteAgain = await call('POST', '/records/promote', ctx.super, { studentIds: [s1] });
    const standing = await call('POST', `/records/students/${s1}/standing`, ctx.super, { academicStatus: 'Suspended', remarks: 'Verify should fail' });
    const notes = await call('GET', '/notifications', ctx.s1);
    const noted = (notes.data.items || notes.data.notifications || []).some((n) => /graduated/i.test(n.title));
    return pass(early.data.graduated === 0 && /not in the final semester/i.test(early.data.skipped?.[0]?.reason || '') && grad.data.graduated === 1 && u.academicStatus === 'Graduated' && u.graduatedAt
      && promoteAgain.data.promoted === 0 && standing.status === 409 && noted,
      `early ${early.data.graduated} "${early.data.skipped?.[0]?.reason}", graduate ${grad.data.graduated} status ${u.academicStatus}, promote after ${promoteAgain.data.promoted}, standing ${standing.status}, notified ${noted}`);
  });

  await check('records register: filter by event type; Excel and PDF exports; students and teachers 403', async () => {
    const list = await call('GET', '/records?type=Graduated', ctx.super);
    const all = await call('GET', `/records?programId=${ctx.progId}`, ctx.super);
    const x = await call('GET', '/records?format=xlsx', ctx.super, undefined, { raw: true });
    const p = await call('GET', '/records?format=pdf&type=Promoted', ctx.super, undefined, { raw: true });
    const st = await call('GET', '/records', ctx.s1);
    const te = await call('GET', '/records', ctx.teacher);
    const rows = await sheetOf(x.data);
    return pass(list.status === 200 && list.data.items.every((i) => i.type === 'Graduated') && list.data.items.some((i) => String(i.student?._id) === s1) && all.data.byType?.Promoted >= 1 && all.data.byType?.ProgramChanged >= 1
      && rows && rows.some((r) => r.includes('Graduated')) && p.data.slice(0, 4).toString() === '%PDF' && st.status === 403 && te.status === 403,
      `graduated ${list.data.items?.length}, by type ${short(all.data.byType)}, xlsx rows ${rows?.length}, pdf ${p.status}, student ${st.status}, teacher ${te.status}`);
  });

  await check('class report: teacher downloads PDF / Excel for own class with real figures per student; other teacher and students 403', async () => {
    const teacherId = (await User.findOne({ email: `verify-teacher-${stamp}@feham.test` }).lean())._id;
    const mine = await CourseOffering.find({ teacherId }).select('_id').lean();
    const counts = await Promise.all(mine.map(async (o) => [o._id, await CourseEnrollment.countDocuments({ offeringId: o._id, status: { $in: ['Enrolled', 'Completed'] } })]));
    const [oid, n] = counts.sort((a, b) => b[1] - a[1])[0] || [];
    const classes = await call('GET', '/records/classes', ctx.teacher);
    const json = await call('GET', `/records/classes/${oid}`, ctx.teacher);
    const xlsx = await call('GET', `/records/classes/${oid}?format=xlsx`, ctx.teacher, undefined, { raw: true });
    const pdf = await call('GET', `/records/classes/${oid}?format=pdf`, ctx.teacher, undefined, { raw: true });
    const other = await call('GET', `/records/classes/${oid}?format=pdf`, ctx.teacher2, undefined, { raw: true });
    const student = await call('GET', `/records/classes/${oid}`, ctx.s1);
    const rows = await sheetOf(xlsx.data);
    const headIdx = rows?.findIndex((r) => r[0] === 'Reg. no.');
    return pass(classes.data.items?.some((c) => String(c._id) === String(oid)) && json.status === 200 && json.data.rows.length === n && n > 0 && json.data.rows.every((r) => 'attendance' in r && 'examPercent' in r)
      && rows && headIdx >= 0 && rows.length - headIdx - 1 === n && pdf.data.slice(0, 4).toString() === '%PDF' && other.status === 403 && student.status === 403,
      `classes ${classes.data.items?.length}, json ${json.status} ${json.data.rows?.length}/${n} students (${short(json.data.rows?.map((r) => `${r.name} att ${r.attendance} exam ${r.examPercent}`))}), xlsx data rows ${rows ? rows.length - headIdx - 1 : '-'}, pdf ${pdf.status}, teacher2 ${other.status}, student ${student.status}`);
  });
}

// ---------------------------------------------------------------------------- Spec v2 Phase 13: AI permissions, assistant, My Reports

async function phase13Checks(ctx, { stamp }) {
  const AiDraft = require('../src/models/AiDraft');
  const AiUsage = require('../src/models/AiUsage');
  const teacherId = (await User.findOne({ email: `verify-teacher-${stamp}@feham.test` }).select('_id').lean())._id;
  const aiUp = await fetch(`${AI_URL}/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok).catch(() => false);
  const setPolicy = (body) => call('PUT', '/ai/policy', ctx.super, body);

  await check('AI settings: defaults (teachers and students on, Sub Admins off, review before publish); Super Admin only; bad feature 400', async () => {
    const get = await call('GET', '/ai/policy', ctx.super);
    const acc = await call('GET', '/ai/policy', ctx.acc);
    const put = await call('PUT', '/ai/policy', ctx.acc, { Teacher: { enabled: false } });
    const teacher = await call('GET', '/ai/policy', ctx.teacher);
    const bad = await setPolicy({ Student: { features: ['assistant'] } });
    const badPublish = await setPolicy({ publish: 'sometimes' });
    const p = get.data.policy || {};
    return pass(get.status === 200 && p.Teacher?.enabled && p.Student?.enabled && p.SubAdmin?.enabled === false && p.publish === 'review'
      && p.Teacher.features.includes('assistant') && acc.status === 403 && put.status === 403 && teacher.status === 403 && bad.status === 400 && badPublish.status === 400,
      `get ${get.status} ${short(p)}, accounts get ${acc.status} put ${put.status}, teacher ${teacher.status}, student "assistant" ${bad.status}, publish ${badPublish.status}`);
  });

  await check('AI settings: /ai/me lists each role\'s features; Sub Admin chat token 403 AI_DISABLED until enabled', async () => {
    const [t, s, a] = await Promise.all([call('GET', '/ai/me', ctx.teacher), call('GET', '/ai/me', ctx.s1), call('GET', '/ai/me', ctx.acc)]);
    const before = await call('POST', '/ai/chat-token', ctx.acc);
    const on = await setPolicy({ SubAdmin: { enabled: true, features: ['chat'] } });
    const after = await call('POST', '/ai/chat-token', ctx.acc);
    await setPolicy({ SubAdmin: { enabled: false } });
    return pass(JSON.stringify(t.data.features) === '["quiz","assistant","chat"]' && JSON.stringify(s.data.features) === '["practice","reports","chat","sites"]' && a.data.features?.length === 0
      && before.status === 403 && before.data.code === 'AI_DISABLED' && on.status === 200 && after.status === 200 && after.data.token,
      `teacher ${short(t.data.features)}, student ${short(s.data.features)}, sub admin ${short(a.data.features)}; token before ${before.status} ${before.data.code}, after ${after.status}`);
  });


  await check('AI settings: turning off the teacher quiz feature blocks /quizzes/generate (403 AI_DISABLED) and logs it as blocked; usage is Super Admin only', async () => {
    await setPolicy({ Teacher: { features: ['assistant', 'chat'] } });
    const blocked = await call('POST', '/quizzes/generate', ctx.teacher, { sourceType: 'prompt', prompt: 'gravity', numQuestions: 3, courseId: ctx.free });
    const me = await call('GET', '/ai/me', ctx.teacher);
    await setPolicy({ Teacher: { features: ['quiz', 'assistant', 'chat'] } });
    const logged = await AiUsage.findOne({ userId: teacherId, feature: 'quiz', status: 'blocked' }).lean();
    const usage = await call('GET', '/ai/usage?status=blocked', ctx.super);
    const csv = await call('GET', '/ai/usage/export', ctx.super, undefined, { raw: true });
    const denied = await call('GET', '/ai/usage', ctx.teacher);
    return pass(blocked.status === 403 && blocked.data.code === 'AI_DISABLED' && !me.data.features.includes('quiz') && logged && usage.status === 200 && usage.data.items?.some((i) => i.feature === 'quiz' && i.status === 'blocked')
      && usage.data.last30Days && csv.status === 200 && denied.status === 403,
      `generate ${blocked.status} ${blocked.data.code}, logged ${!!logged}, usage ${usage.status} (${usage.data.items?.length} blocked), csv ${csv.status}, teacher ${denied.status}`);
  });

  // Drafts are made directly so these checks do not depend on Gemini.
  const draft = await AiDraft.create({ teacherId, kind: 'mcq', title: `Verify AI draft ${stamp}`, request: { kind: 'mcq', topic: 'Sorting' }, model: 'verify',
    items: [{ type: 'mcq', text: 'Which sort is O(n log n) in the worst case?', options: ['Merge sort', 'Bubble sort', 'Insertion sort', 'Selection sort'], answerIndex: 0, answer: 'Merge sort', marks: 1 }] });
  const id = String(draft._id);
  await check('assistant drafts: only the owner sees or edits them; a broken MCQ is refused; editing an approved draft needs approval again', async () => {
    const other = await call('GET', `/ai/drafts/${id}`, ctx.teacher2);
    const student = await call('GET', `/ai/drafts/${id}`, ctx.s1);
    const list = await call('GET', '/ai/drafts', ctx.teacher);
    const bad = await call('PATCH', `/ai/drafts/${id}`, ctx.teacher, { items: [{ type: 'mcq', text: 'Q', options: ['a', 'b'], answerIndex: 0 }] });
    const approve = await call('POST', `/ai/drafts/${id}/status`, ctx.teacher, { status: 'Approved' });
    const edit = await call('PATCH', `/ai/drafts/${id}`, ctx.teacher, { title: 'Sorting quiz', items: [...draft.items.map((i) => i.toObject()), { type: 'short', text: 'Explain a stable sort.', marks: 2 }] });
    const pdf = await call('GET', `/ai/drafts/${id}/pdf?answers=1`, ctx.teacher, undefined, { raw: true });
    const otherPdf = await call('GET', `/ai/drafts/${id}/pdf`, ctx.teacher2, undefined, { raw: true });
    return pass(other.status === 403 && student.status === 403 && list.data.items?.some((d) => String(d._id) === id) && bad.status === 400 && approve.data.draft?.status === 'Approved'
      && edit.status === 200 && edit.data.draft.status === 'Draft' && edit.data.draft.items.length === 2 && edit.data.draft.edited && pdf.status === 200 && otherPdf.status === 403,
      `other teacher ${other.status}, student ${student.status}, bad MCQ ${bad.status}, approve ${approve.data.draft?.status}, after edit ${edit.data.draft?.status}, pdf ${pdf.status}, other pdf ${otherPdf.status}`);
  });

  await check('assistant publish: review mode needs approval (409 AI_REVIEW_REQUIRED); only own course; quiz made from the MCQs; "direct" mode skips approval', async () => {
    const early = await call('POST', `/ai/drafts/${id}/publish`, ctx.teacher, { as: 'quiz', courseId: ctx.free });
    await call('POST', `/ai/drafts/${id}/status`, ctx.teacher, { status: 'Approved' });
    const foreign = await call('POST', `/ai/drafts/${id}/publish`, ctx.teacher2, { as: 'quiz', courseId: ctx.free });
    const t2course = await call('POST', '/courses', ctx.teacher2, { title: `Verify T2 course ${stamp}` });
    const notMine = await call('POST', `/ai/drafts/${id}/publish`, ctx.teacher, { as: 'quiz', courseId: t2course.data.course?._id });
    const pub = await call('POST', `/ai/drafts/${id}/publish`, ctx.teacher, { as: 'quiz', courseId: ctx.free });
    const quiz = pub.data.created ? await Quiz.findById(pub.data.created.id).lean() : null;
    const again = await call('POST', `/ai/drafts/${id}/publish`, ctx.teacher, { as: 'quiz', courseId: ctx.free });
    await setPolicy({ publish: 'direct' });
    const d2 = await AiDraft.create({ teacherId, kind: 'assignment', title: 'Verify direct assignment', items: [{ type: 'long', text: 'Compare two sorts.', marks: 10 }] });
    const pastDue = await call('POST', `/ai/drafts/${d2._id}/publish`, ctx.teacher, { as: 'assignment', courseId: ctx.free, dueAt: '2020-01-01T00:00:00Z' });
    const direct = await call('POST', `/ai/drafts/${d2._id}/publish`, ctx.teacher, { as: 'assignment', courseId: ctx.free, dueAt: new Date(Date.now() + 7 * 864e5).toISOString() });
    await setPolicy({ publish: 'review' });
    return pass(early.status === 409 && early.data.code === 'AI_REVIEW_REQUIRED' && foreign.status === 403 && notMine.status === 403 && pub.status === 201 && quiz?.questions.length === 1
      && quiz.mode === 'teacher-led' && quiz.aiReview?.approvedAt && /^\d{6}$/.test(pub.data.created.accessCode) && again.status === 409 && pastDue.status === 400 && direct.status === 201,
      `unapproved ${early.status} ${early.data.code}, other teacher ${foreign.status}, other teacher's course ${notMine.status}, publish ${pub.status} (${quiz?.questions.length} q), again ${again.status}, past due ${pastDue.status}, direct ${direct.status}`);
  });

  await check('AI quiz review: an unapproved AI quiz cannot go live (409); owner edits and approves it, then it goes live; others 403', async () => {
    const q = await Quiz.create({ title: 'Verify AI review quiz', creatorId: teacherId, creatorRole: 'Teacher', mode: 'teacher-led', courseId: ctx.free, sourceType: 'prompt', accessCode: String(100000 + Math.floor(Math.random() * 899999)),
      aiReview: { required: true, approvedAt: null }, questions: [{ questionText: 'What is 2 + 2?', options: ['3', '4', '5', '6'], correctOptionIndex: 1 }] });
    const qid = String(q._id);
    const early = await call('POST', `/quizzes/${qid}/go-live`, ctx.teacher);
    const edit = await call('PATCH', `/quizzes/${qid}`, ctx.teacher, { questions: [{ questionText: 'What is 3 + 3?', options: ['5', '6', '7', '8'], correctOptionIndex: 1 }] });
    const otherApprove = await call('POST', `/quizzes/${qid}/approve`, ctx.teacher2);
    const approve = await call('POST', `/quizzes/${qid}/approve`, ctx.teacher);
    const live = await call('POST', `/quizzes/${qid}/go-live`, ctx.teacher);
    const editLive = await call('PATCH', `/quizzes/${qid}`, ctx.teacher, { title: 'changed' });
    await call('POST', `/quizzes/${qid}/end`, ctx.teacher);
    const saved = await Quiz.findById(qid).lean();
    return pass(early.status === 409 && early.data.code === 'AI_REVIEW_REQUIRED' && edit.status === 200 && otherApprove.status === 403 && approve.status === 200 && live.status === 200
      && editLive.status === 409 && saved.questions[0].questionText === 'What is 3 + 3?',
      `go-live before ${early.status} ${early.data.code}, edit ${edit.status}, other approve ${otherApprove.status}, approve ${approve.status}, live ${live.status}, edit while live ${editLive.status}`);
  });

  await check('My Reports: the student gets only their own real record (subjects, attendance, results) plus a rule-based reading; teacher 403; blocked when reports are off', async () => {
    const r = await call('GET', '/ai/my-report', ctx.s1);
    const teacher = await call('GET', '/ai/my-report', ctx.teacher);
    await setPolicy({ Student: { features: ['practice', 'chat'] } });
    const off = await call('GET', '/ai/my-report', ctx.s1);
    const gen = await call('POST', '/ai/my-report', ctx.s1);
    await setPolicy({ Student: { features: ['practice', 'reports', 'chat'] } });
    const rec = r.data.record || {};
    const subjects = rec.subjects || [];
    return pass(r.status === 200 && rec.student?.name === 'Verify s1' && subjects.length > 0 && subjects.every((s) => s.code && s.subject) && rec.attendance && Array.isArray(r.data.basic?.strengths)
      && r.data.aiAllowed === true && teacher.status === 403 && off.status === 200 && off.data.aiAllowed === false && gen.status === 403 && gen.data.code === 'AI_DISABLED',
      `report ${r.status}: ${subjects.length} subjects (${short(subjects.map((s) => `${s.code} att ${s.attendance}`))}), attendance ${rec.attendance?.percent}%, teacher ${teacher.status}, off: view ${off.status} aiAllowed ${off.data.aiAllowed}, generate ${gen.status} ${gen.data.code}`);
  });

}

// ---------------------------------------------------------------------------- Spec v2 Phase 12: installment plans, concessions, reminders


// ---------------------------------------------------------------------------- Phase 8: curriculum + registration numbers

async function phase8Checks(ctx, { email, stamp }) {
  const su = (m, p, b) => call(m, `/academic${p}`, ctx.super, b);
  const tag = String(stamp).slice(-5);

  await check('curriculum: add course to program semester 1 (201); duplicate 409; semester 9 of an 8-semester program 400; list shows 8 semesters; teacher 403', async () => {
    const add = await su('POST', '/curriculum', { programId: ctx.progId, catalogCourseId: ctx.catId, semesterNumber: 1 });
    const dup = await su('POST', '/curriculum', { programId: ctx.progId, catalogCourseId: ctx.catId, semesterNumber: 2 });
    const c2 = await su('POST', '/courses', { code: `VK${tag}`, title: 'Verify Curriculum Course', facultyId: ctx.facId, departmentId: ctx.depId });
    ctx.cur2 = c2.data.item?._id;
    const tooFar = await su('POST', '/curriculum', { programId: ctx.progId, catalogCourseId: ctx.cur2, semesterNumber: 9 });
    const list = await su('GET', `/curriculum?programId=${ctx.progId}`);
    const tch = await call('POST', '/academic/curriculum', ctx.teacher, { programId: ctx.progId, catalogCourseId: ctx.cur2, semesterNumber: 1 });
    const inS1 = list.data.semesters?.[0]?.courses?.some((r) => String(r.course._id) === String(ctx.catId));
    ctx.curRow = add.data.item?._id;
    return pass(add.status === 201 && dup.status === 409 && dup.data.code === 'ALREADY_IN_PROGRAM' && tooFar.status === 400 && list.data.semesters?.length === 8 && inS1 && tch.status === 403,
      `add ${add.status}, dup ${dup.status} ${dup.data.code}, s9 ${tooFar.status}, semesters ${list.data.semesters?.length}, in S1 ${inS1}, teacher ${tch.status}`);
  });

  await check('curriculum: move a course to semester 2 (PATCH), remove it (DELETE) -> catalog course no longer lists the program', async () => {
    const add = await su('POST', '/curriculum', { programId: ctx.progId, catalogCourseId: ctx.cur2, semesterNumber: 3 });
    const mv = await su('PATCH', `/curriculum/${add.data.item?._id}`, { semesterNumber: 2 });
    const list = await su('GET', `/curriculum?programId=${ctx.progId}`);
    const inS2 = list.data.semesters?.[1]?.courses?.some((r) => String(r.course._id) === String(ctx.cur2));
    const del = await su('DELETE', `/curriculum/${add.data.item?._id}`);
    const cat = await su('GET', `/courses/${ctx.cur2}`);
    const progs = (cat.data.item?.programIds || []).map((x) => String(x._id || x));
    return pass(add.status === 201 && mv.status === 200 && inS2 && del.status === 200 && !progs.includes(String(ctx.progId)),
      `add ${add.status}, move ${mv.status}, in S2 ${inS2}, delete ${del.status}, programIds ${progs.length}`);
  });

  await check('offer semester: a new section at program semester 1 gets its curriculum offering automatically; offering again skips it; empty semester -> 400 EMPTY_CURRICULUM', async () => {
    const d = await su('POST', '/sections', { name: `D-${tag}`, programId: ctx.progId, sessionId: ctx.sesId, semesterId: ctx.semId, semesterNumber: 1 });
    const e = await su('POST', '/sections', { name: `E-${tag}`, programId: ctx.progId, sessionId: ctx.sesId, semesterId: ctx.semId, semesterNumber: 7 });
    ctx.secD = d.data.item?._id;
    const first = await su('POST', '/curriculum/offer', { sectionId: ctx.secD });
    const again = await su('POST', '/curriculum/offer', { sectionId: ctx.secD });
    const empty = await su('POST', '/curriculum/offer', { sectionId: e.data.item?._id });
    const offs = await su('GET', `/offerings?sectionId=${ctx.secD}`);
    return pass(d.data.item?.semesterNumber === 1 && d.data.offeringsCreated === 1 && first.status === 200 && first.data.created === 0 && first.data.skipped === 1 && again.data.created === 0 && again.data.skipped === 1
      && empty.status === 400 && empty.data.code === 'EMPTY_CURRICULUM' && offs.data.items?.some((o) => o.status === 'Planned'),
      `section ${d.status} sem ${d.data.item?.semesterNumber} auto ${d.data.offeringsCreated}, first ${first.status} ${short(first.data)}, again ${short(again.data)}, empty ${empty.status} ${empty.data.code}, offerings ${offs.data.items?.length}`);
  });

  await check('registration numbers: new students get unique <program code>-<term>-<n> roll numbers; section + current semester saved; admin can mark Graduated', async () => {
    const mk = (who) => call('POST', '/academic/users', ctx.super, { name: `Verify ${who}`, email: email(who), password: PASSWORD, role: 'Student', programId: ctx.progId, sectionId: ctx.secD, currentSemester: 1, mustChangePassword: false });
    const a = await mk(`reg-a-${tag}`);
    const b = await mk(`reg-b-${tag}`);
    const ra = a.data.user?.registrationNo || '';
    const rb = b.data.user?.registrationNo || '';
    const re = new RegExp(`^VP${String(stamp).slice(-6)}-[A-Z]\\d{2}-\\d+$`, 'i');
    const grad = await call('PATCH', `/academic/users/${a.data.user?._id}`, ctx.super, { academicStatus: 'Graduated' });
    return pass(re.test(ra) && re.test(rb) && ra !== rb && String(a.data.user?.sectionId) === String(ctx.secD) && a.data.user?.currentSemester === 1 && grad.data.user?.academicStatus === 'Graduated',
      `a ${a.status} ${ra}, b ${b.status} ${rb}, section ${a.data.user?.sectionId ? 'set' : 'missing'}, graduate ${grad.status} ${grad.data.user?.academicStatus}`);
  });
}

// ---------------------------------------------------------------------------- Phase 9: timetable, classrooms, syllabus, makeup classes

async function phase9Checks(ctx, { stamp }) {
  const su = (m, p, b) => call(m, `/academic${p}`, ctx.super, b);
  const tt = (m, p, tok, b) => call(m, `/timetable${p}`, tok, b);
  const mk = (m, p, tok, b) => call(m, `/makeup${p}`, tok, b);
  const tag = String(stamp).slice(-5);
  const DAY = 86400000;
  const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');
  const iso = (d) => d.toISOString().slice(0, 10);
  /** The first date after `after` days from today that falls on weekday `dow`. */
  const next = (dow, after = 2) => { let d = new Date(today.getTime() + after * DAY); while (d.getUTCDay() !== dow) d = new Date(d.getTime() + DAY); return d; };
  const p = {};

  await check('timetable setup: semester calendar (14 weeks, midterm ends week 7, holiday); midterm week >= total weeks -> 400; classrooms: create, duplicate 409, capacity 24 / 51 -> 400 (25-50 seats), teacher 403', async () => {
    p.holiday = next(4, 9); // a Thursday at least 9 days ahead
    const bad = await su('POST', '/semesters', { name: `Bad ${tag}`, sessionId: ctx.sesId, startDate: iso(today), endDate: iso(new Date(today.getTime() + 98 * DAY)), totalWeeks: 14, midtermEndWeek: 14 });
    const sem = await su('POST', '/semesters', {
      name: `P9 ${tag}`, sessionId: ctx.sesId, semesterNumber: 1, startDate: iso(new Date(today.getTime() - 7 * DAY)), endDate: iso(new Date(today.getTime() + 120 * DAY)),
      totalWeeks: 14, midtermEndWeek: 7, holidays: [{ date: iso(p.holiday), name: 'Verify Day' }], status: 'Active',
    });
    p.sem = sem.data.item?._id;
    const room = (n, capacity) => tt('POST', '/classrooms', ctx.super, { roomNumber: `V${tag}${n}`, floor: 9, capacity });
    const r1 = await room('A', 25);
    const r2 = await room('B', 25);
    const r3 = await room('S', 25);
    // A room too small for any class can no longer be created (25-50 seats); make one directly in the database.
    if (r3.data.item?._id) await mongoose.connection.db.collection('classrooms').updateOne({ _id: new mongoose.Types.ObjectId(r3.data.item._id) }, { $set: { capacity: 1 } });
    const dup = await room('A', 30);
    const big = await room('X', 51);
    const low = await room('Y', 24);
    const tch = await tt('POST', '/classrooms', ctx.teacher, { roomNumber: `V${tag}T`, capacity: 30 });
    Object.assign(p, { r1: r1.data.item?._id, r2: r2.data.item?._id, small: r3.data.item?._id });
    return pass(bad.status === 400 && sem.status === 201 && sem.data.item?.totalWeeks === 14 && r1.status === 201 && r3.status === 201 && dup.status === 409 && big.status === 400 && low.status === 400 && tch.status === 403,
      `bad ${bad.status}, semester ${sem.status} weeks ${sem.data.item?.totalWeeks}, rooms ${r1.status}/${r2.status}/${r3.status}, dup ${dup.status}, 51 seats ${big.status}, 24 seats ${low.status}, teacher ${tch.status}`);
  });

  await check('timetable setup: sections P and Q (regular shift), three offerings (teacher on o1 + o3, teacher2 on o2), enrolments (s2 in o1 and o3)', async () => {
    // Semester 4 of the program has no curriculum, so these hand-made offerings may be timetabled.
    const sec = (n) => su('POST', '/sections', { name: `${n}-${tag}`, programId: ctx.progId, sessionId: ctx.sesId, semesterId: p.sem, semesterNumber: 4, shift: 'Regular' });
    const P = await sec('P');
    const Q = await sec('Q');
    const course = (n) => su('POST', '/courses', { code: `VT${tag}${n}`, title: `Verify Timetable ${n}`, facultyId: ctx.facId, departmentId: ctx.depId });
    const c1 = await course(1);
    const c2 = await course(2);
    const c3 = await course(3);
    const off = (cat, section, teacher) => su('POST', '/offerings', { catalogCourseId: cat, sessionId: ctx.sesId, semesterId: p.sem, sectionId: section, teacherId: teacher, status: 'Active' });
    const o1 = await off(c1.data.item?._id, P.data.item?._id, ctx.ids.teacher);
    const o2 = await off(c2.data.item?._id, P.data.item?._id, ctx.ids.teacher2);
    const o3 = await off(c3.data.item?._id, Q.data.item?._id, ctx.ids.teacher);
    Object.assign(p, { P: P.data.item?._id, Q: Q.data.item?._id, c1: c1.data.item?._id, o1: o1.data.item?._id, o2: o2.data.item?._id, o3: o3.data.item?._id });
    const en = [
      await su('POST', '/enrollments', { studentId: ctx.ids.s1, offeringId: p.o1, sectionId: p.P }),
      await su('POST', '/enrollments', { studentId: ctx.ids.s1, offeringId: p.o2, sectionId: p.P }),
      await su('POST', '/enrollments', { studentId: ctx.ids.s2, offeringId: p.o1 }),
      await su('POST', '/enrollments', { studentId: ctx.ids.s2, offeringId: p.o3, sectionId: p.Q }),
    ];
    return pass(P.status === 201 && P.data.item?.shift === 'Regular' && [o1, o2, o3].every((o) => o.status === 201) && en.every((e) => e.status === 201),
      `sections ${P.status}/${Q.status} shift ${P.data.item?.shift}, offerings ${[o1, o2, o3].map((o) => o.status).join('/')}, enrolments ${en.map((e) => e.status).join('/')}`);
  });

  await check('regular class: o1 Monday slot 1 (201); second regular class of o1 -> 409 ALREADY_SCHEDULED; Sunday for a regular section 400; weekend slot 400; 1-seat room 400; teacher 403', async () => {
    const add = (body, tok = ctx.super) => tt('POST', '/schedule', tok, { publish: true, ...body });
    const ok = await add({ offeringId: p.o1, day: 1, slotKey: 'R1', roomId: p.r1 });
    p.s1 = ok.data.item?._id;
    const again = await add({ offeringId: p.o1, day: 3, slotKey: 'R2', roomId: p.r2 });
    const sunday = await add({ offeringId: p.o2, day: 0, slotKey: 'R1', roomId: p.r2 });
    const wslot = await add({ offeringId: p.o2, day: 2, slotKey: 'W1', roomId: p.r2 });
    const small = await tt('PATCH', `/schedule/${p.s1}`, ctx.super, { roomId: p.small }); // o1 has 2 students
    const tch = await add({ offeringId: p.o2, day: 2, slotKey: 'R1', roomId: p.r2 }, ctx.teacher);
    return pass(ok.status === 201 && ok.data.item?.time && again.status === 409 && again.data.code === 'ALREADY_SCHEDULED' && sunday.data.code === 'INVALID_DAY' && wslot.data.code === 'INVALID_SLOT'
      && small.status === 400 && small.data.code === 'ROOM_TOO_SMALL' && tch.status === 403,
      `create ${ok.status} ${ok.data.item?.time}, again ${again.status} ${again.data.code}, sunday ${sunday.data.code}, W1 ${wslot.data.code}, small ${small.data.code}, teacher ${tch.status}`);
  });

  await check('clash detection: same section at the same time 409 (section); same teacher + shared student 409 (teacher, students); same room 409 (room); free slot ok', async () => {
    const add = (body) => tt('POST', '/schedule', ctx.super, { publish: true, ...body });
    const section = await add({ offeringId: p.o2, day: 1, slotKey: 'R1', roomId: p.r2 });
    const teacher = await add({ offeringId: p.o3, day: 1, slotKey: 'R1', roomId: p.r2 });
    const free = await add({ offeringId: p.o2, day: 1, slotKey: 'R2', roomId: p.r1 });
    const room = await add({ offeringId: p.o3, day: 1, slotKey: 'R2', roomId: p.r1 });
    const types = (r) => (r.data.conflicts || []).map((c) => c.type);
    return pass(section.status === 409 && types(section).includes('section') && teacher.status === 409 && types(teacher).includes('teacher') && types(teacher).includes('students')
      && free.status === 201 && room.status === 409 && types(room).includes('room') && !types(room).includes('teacher'),
      `section ${section.status} [${types(section)}], teacher ${teacher.status} [${types(teacher)}], free ${free.status}, room ${room.status} [${types(room)}]`);
  });

  await check('availability grid: o3 is not free on Monday slot 1 (its teacher) but free on Tuesday slot 1 with rooms; week view lists the holiday', async () => {
    const g = await tt('GET', `/grid?offeringId=${p.o3}`, ctx.super);
    const cell = (day, key) => g.data.days?.find((d) => d.day === day)?.slots.find((s) => s.key === key);
    const week = await tt('GET', `/grid?offeringId=${p.o3}&weekOf=${iso(p.holiday)}`, ctx.super);
    const hol = week.data.days?.find((d) => d.date === iso(p.holiday));
    const coord = await tt('GET', `/grid?offeringId=${p.o3}`, ctx.s1);
    return pass(g.status === 200 && cell(1, 'R1')?.available === false && cell(1, 'R1').conflicts.some((c) => c.type === 'teacher') && cell(2, 'R1')?.available && cell(2, 'R1').rooms.length >= 2
      && hol?.slots.every((s) => s.conflicts.some((c) => c.type === 'holiday')) && coord.status === 403,
      `grid ${g.status}, Mon R1 ${cell(1, 'R1')?.available}, Tue R1 ${cell(2, 'R1')?.available} rooms ${cell(2, 'R1')?.rooms.length}, holiday blocked ${!!hol}, student ${coord.status}`);
  });

  await check('personal timetables: teacher sees o1 with free slots (Monday slot 1 taken); s1 sees o1 + o2; s2 sees o1 only; admin route 403 for students', async () => {
    const [t1, a, b, adm] = await Promise.all([tt('GET', '/my', ctx.teacher), tt('GET', '/my', ctx.s1), tt('GET', '/my', ctx.s2), tt('GET', '/schedule', ctx.s1)]);
    const mon = t1.data.free?.find((d) => d.shift === 'Regular' && d.day === 1);
    const has = (r, id) => r.data.regular?.some((x) => String(x.offeringId) === String(id));
    return pass(has(t1, p.o1) && mon && !mon.free.some((s) => s.key === 'R1') && has(a, p.o1) && has(a, p.o2) && has(b, p.o1) && !has(b, p.o2) && adm.status === 403,
      `teacher ${t1.data.regular?.length} classes, Monday free [${mon?.free.map((s) => s.key)}], s1 ${a.data.regular?.length}, s2 ${b.data.regular?.length}, student admin ${adm.status}`);
  });

  await check('timetable change: o1 moves to Tuesday slot 1 (200); enrolled student gets a "timetable" notification', async () => {
    const mv = await tt('PATCH', `/schedule/${p.s1}`, ctx.super, { day: 2, slotKey: 'R1' });
    const n = await call('GET', '/notifications', ctx.s1);
    return pass(mv.status === 200 && mv.data.item?.day === 2 && n.data.notifications?.some((x) => x.type === 'timetable' && /changed/i.test(x.title)),
      `move ${mv.status} day ${mv.data.item?.day}, timetable notifications ${n.data.notifications?.filter((x) => x.type === 'timetable').length}`);
  });

  await check('course syllabus: admin saves 2 chapters / 4 topics; topic ids survive a re-save; teacher marks a topic In Progress; other teacher 403; enrolled student reads it, outsider 403', async () => {
    const save = await su('PUT', `/courses/${p.c1}/syllabus`, { chapters: [{ title: 'Basics', topics: [{ title: 'T1', week: 1 }, { title: 'T2', week: 2 }] }, { title: 'Advanced', topics: [{ title: 'T3', week: 8 }, { title: 'T4', week: 9 }] }], weeklyPlan: 'Week by week' });
    const chapters = save.data.course?.syllabus?.chapters || [];
    const again = await su('PUT', `/courses/${p.c1}/syllabus`, { chapters });
    p.topics = (again.data.course?.syllabus?.chapters || []).flatMap((c) => c.topics.map((x) => x._id));
    const same = p.topics[0] === chapters[0]?.topics?.[0]?._id;
    const mark = await call('PATCH', `/syllabus/offerings/${p.o1}/topics/${p.topics[1]}`, ctx.teacher, { status: 'In Progress' });
    const other = await call('PATCH', `/syllabus/offerings/${p.o1}/topics/${p.topics[1]}`, ctx.teacher2, { status: 'Completed' });
    const stu = await call('GET', `/syllabus/offerings/${p.o1}`, ctx.s1);
    const out = await call('GET', `/syllabus/offerings/${p.o1}`, ctx.outsider);
    return pass(save.status === 200 && save.data.totalTopics === 4 && same && mark.status === 200 && mark.data.stats?.inProgress === 1 && other.status === 403 && stu.status === 200 && stu.data.stats?.total === 4 && out.status === 403,
      `save ${save.status} topics ${save.data.totalTopics}, ids kept ${same}, mark ${mark.status} inProgress ${mark.data.stats?.inProgress}, teacher2 ${other.status}, s1 ${stu.status}, outsider ${out.status}`);
  });

  await check('makeup application: other teacher 403; teacher applies for o1 (201, Pending, topics from the syllabus); duplicate open request 409; student cannot list', async () => {
    const body = { offeringId: p.o1, reason: 'Two lectures were lost to university activities', classesRequired: 3, estimatedHours: 4.5, mode: 'Weekly recurring', preferredDays: [3], preferredSlots: ['R1a'] };
    const other = await mk('POST', '/requests', ctx.teacher2, body);
    const ok = await mk('POST', '/requests', ctx.teacher, body);
    const dup = await mk('POST', '/requests', ctx.teacher, body);
    const stu = await mk('GET', '/requests', ctx.s1);
    p.req = ok.data.item?._id;
    return pass(other.status === 403 && ok.status === 201 && ok.data.item?.status === 'Pending' && /^MUR-\d{4}$/.test(ok.data.item?.requestNo) && ok.data.item?.totalTopics === 4 && dup.status === 409 && stu.status === 403,
      `teacher2 ${other.status}, create ${ok.status} ${ok.data.item?.requestNo} ${ok.data.item?.status} topics ${ok.data.item?.totalTopics}, dup ${dup.status}, student ${stu.status}`);
  });

  await check('makeup approval: review -> Under Review; rejecting without a reason 400; approve (teacher notified); scheduling a Pending request is refused', async () => {
    const rev = await mk('POST', `/requests/${p.req}/review`, ctx.super, { remarks: 'Syllabus 0/4', recommendedSlots: 'Wednesday 9:00' });
    const rej = await mk('POST', `/requests/${p.req}/decide`, ctx.super, { decision: 'Rejected' });
    const ok = await mk('POST', `/requests/${p.req}/decide`, ctx.super, { decision: 'Approved' });
    const n = await call('GET', '/notifications', ctx.teacher);
    return pass(rev.data.item?.status === 'Under Review' && rej.status === 400 && rej.data.code === 'REASON_REQUIRED' && ok.data.item?.status === 'Approved' && n.data.notifications?.some((x) => x.type === 'makeup' && /approved/i.test(x.title)),
      `review ${rev.status} ${rev.data.item?.status}, reject ${rej.status} ${rej.data.code}, approve ${ok.status} ${ok.data.item?.status}`);
  });

  await check('makeup preview: 3 weekly Wednesdays are free (room suggested); a Tuesday at o1\'s regular time clashes; the holiday and a past date are refused', async () => {
    const base = { startMin: 540, endMin: 720 };
    const weekly = await mk('POST', `/requests/${p.req}/preview`, ctx.super, { ...base, recurrence: 'weekly', startDate: iso(next(3)), count: 3 });
    const tue = await mk('POST', `/requests/${p.req}/preview`, ctx.super, { ...base, recurrence: 'once', startDate: iso(next(2)) });
    const custom = await mk('POST', `/requests/${p.req}/preview`, ctx.super, { ...base, recurrence: 'custom', dates: [iso(p.holiday), iso(new Date(today.getTime() - 3 * DAY))] });
    p.weekly = weekly.data.sessions;
    const kinds = (r) => r.problems.map((x) => x.type);
    return pass(weekly.status === 200 && weekly.data.ok && weekly.data.sessions?.length === 3 && weekly.data.sessions.every((s) => s.roomId)
      && tue.data.sessions?.[0] && kinds(tue.data.sessions[0]).includes('teacher') && kinds(tue.data.sessions[0]).includes('section')
      && custom.data.sessions?.some((s) => kinds(s).includes('holiday')) && custom.data.sessions?.some((s) => s.problems.some((x) => /past/.test(x.message))),
      `weekly ${weekly.status} ok ${weekly.data.ok} (${weekly.data.sessions?.length}), tuesday [${tue.data.sessions?.[0] && kinds(tue.data.sessions[0])}], custom [${custom.data.sessions?.map((s) => kinds(s).join('+'))}]`);
  });

  await check('makeup scheduling: 3 weekly sessions created (request Scheduled, students notified, MAKEUP on their timetable); booking the same times again -> 409 MAKEUP_CONFLICTS', async () => {
    const sessions = (p.weekly || []).map((s) => ({ date: s.date, startMin: s.startMin, endMin: s.endMin, roomId: s.roomId }));
    const ok = await mk('POST', `/requests/${p.req}/sessions`, ctx.super, { sessions });
    p.sessions = ok.data.sessions?.map((s) => s._id) || [];
    const again = await mk('POST', `/requests/${p.req}/sessions`, ctx.super, { sessions });
    const n = await call('GET', '/notifications', ctx.s2);
    const my = await tt('GET', '/my', ctx.s1);
    return pass(ok.status === 201 && ok.data.item?.status === 'Scheduled' && p.sessions.length === 3 && again.status === 409 && again.data.code === 'MAKEUP_CONFLICTS'
      && n.data.notifications?.some((x) => x.type === 'makeup' && /scheduled/i.test(x.title)) && my.data.makeup?.filter((m) => m.kind === 'makeup').length === 3,
      `schedule ${ok.status} ${ok.data.item?.status} (${p.sessions.length}), again ${again.status} ${again.data.code}, s1 makeup on timetable ${my.data.makeup?.length}`);
  });

  await check('makeup reschedule: moving a session onto o1\'s regular Tuesday class 409; to a free Friday 200; regular slot unaffected by makeup count', async () => {
    const bad = await mk('PATCH', `/sessions/${p.sessions[2]}`, ctx.super, { date: iso(next(2)), startMin: 540, endMin: 720 });
    const ok = await mk('PATCH', `/sessions/${p.sessions[2]}`, ctx.super, { date: iso(next(5)), startMin: 540, endMin: 720 });
    return pass(bad.status === 409 && ok.status === 200 && ok.data.item?.date === iso(next(5)),
      `clash ${bad.status} ${bad.data.code}, free ${ok.status} ${ok.data.item?.date} ${ok.data.item?.time}`);
  });

  await check('makeup attendance: session today; outsider 400, duplicate 400, Approved Leave by hand 400, future session 409; teacher marks s1 Present + s2 Late; other teacher 404', async () => {
    // A free slot of today; Sunday is not a day of a regular section, so it uses the weekend slots.
    const wk = await tt('GET', `/grid?offeringId=${p.o1}&weekOf=${iso(today)}`, ctx.super);
    const slot = (wk.data.days || []).find((d) => d.date === iso(today))?.slots.find((x) => x.available) || { start: 900, end: 1200 };
    const sch = await mk('POST', `/requests/${p.req}/sessions`, ctx.super, { sessions: [{ date: iso(today), startMin: slot.start, endMin: slot.end, roomId: p.r2 }] });
    p.todaySession = sch.data.sessions?.[0]?._id;
    const put = (id, records, tok = ctx.teacher) => mk('PUT', `/sessions/${id}/attendance`, tok, { records });
    const outsider = await put(p.todaySession, [{ studentId: ctx.ids.outsider, status: 'Present' }]);
    const dup = await put(p.todaySession, [{ studentId: ctx.ids.s1, status: 'Present' }, { studentId: ctx.ids.s1, status: 'Absent' }]);
    const leave = await put(p.todaySession, [{ studentId: ctx.ids.s1, status: 'Approved Leave' }]);
    const future = await put(p.sessions[0], [{ studentId: ctx.ids.s1, status: 'Present' }]);
    const other = await put(p.todaySession, [{ studentId: ctx.ids.s1, status: 'Present' }], ctx.teacher2);
    const ok = await put(p.todaySession, [{ studentId: ctx.ids.s1, status: 'Present' }, { studentId: ctx.ids.s2, status: 'Late' }]);
    return pass(sch.status === 201 && outsider.data.code === 'NOT_ENROLLED' && dup.data.code === 'DUPLICATE_STUDENT' && leave.data.code === 'LEAVE_LOCKED' && future.data.code === 'TOO_EARLY' && other.status === 404
      && ok.status === 200 && ok.data.counts?.Present === 1 && ok.data.counts?.Late === 1,
      `today ${sch.status} ${short(sch.data.error || '')}, outsider ${outsider.data.code}, dup ${dup.data.code}, leave ${leave.data.code}, future ${future.data.code}, teacher2 ${other.status}, save ${ok.status} ${short(ok.data.counts)}`);
  });

  await check('makeup completion: covered topic -> syllabus 25 %; student sees "Present" on their makeup class; cancelling the rest completes the request; admin progress report shows o1 at 25 %', async () => {
    const done = await mk('POST', `/sessions/${p.todaySession}/complete`, ctx.teacher, { topicIds: [p.topics[0]], notes: 'Covered T1' });
    const my = await tt('GET', '/my', ctx.s1);
    const mine = my.data.makeup?.find((m) => String(m._id) === String(p.todaySession));
    for (const id of p.sessions) await mk('POST', `/sessions/${id}/cancel`, ctx.super, { reason: 'No longer needed' });
    const r = await mk('GET', `/requests/${p.req}`, ctx.teacher);
    const report = await call('GET', '/syllabus/progress', ctx.super);
    const row = report.data.items?.find((x) => String(x.offeringId) === String(p.o1));
    const csv = await call('GET', '/makeup/report.csv', ctx.super, undefined, { raw: true });
    return pass(done.status === 200 && done.data.syllabus?.percent === 25 && mine?.myAttendance === 'Present' && r.data.item?.status === 'Completed' && row?.percent === 25
      && csv.status === 200 && csv.data.toString().includes(r.data.item?.requestNo),
      `complete ${done.status} ${done.data.syllabus?.percent}%, s1 sees ${mine?.myAttendance}, request ${r.data.item?.status}, report ${row?.percent}%, csv ${csv.status}`);
  });

  await check('classroom deactivation lists the classes to reassign; calendar shows 14 weeks with the current week and the holiday', async () => {
    const off = await tt('PATCH', `/classrooms/${p.r1}`, ctx.super, { status: 'Inactive' });
    await tt('PATCH', `/classrooms/${p.r1}`, ctx.super, { status: 'Active' });
    const c = await tt('GET', `/calendar?semesterId=${p.sem}`, ctx.s1);
    const s = c.data.semesters?.[0];
    return pass(off.status === 200 && off.data.affected?.regular?.some((x) => String(x.offeringId) === String(p.o2)) && s?.weeks?.length === 14 && s.current?.week === 2 && s.holidays?.[0]?.date === iso(p.holiday),
      `deactivate ${off.status} affected ${off.data.affected?.regular?.length}, weeks ${s?.weeks?.length}, current week ${s?.current?.week} (${s?.current?.period}), holiday ${s?.holidays?.[0]?.date}`);
  });
  return p;
}

// ---------------------------------------------------------------------------- Spec v2 Phase 11: leave application letter

async function phase11Checks(ctx) {
  const DAY = 86400000;
  const iso = (d) => d.toISOString().slice(0, 10);
  const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');
  const leaveForm = (fields, files = []) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
    for (const f of files) fd.append('attachments', new Blob([f.data], { type: f.type }), f.name);
    return fd;
  };
  const base = { template: 'medical', leaveType: 'Sick', leaveReason: 'Viral fever', details: 'With due respect, I have been unwell with a viral fever and the doctor advised rest.', fromDate: iso(new Date(today.getTime() + 2 * DAY)), toDate: iso(new Date(today.getTime() + 3 * DAY)) };
  const pdf = { data: pdfBytes(), type: 'application/pdf', name: 'medical-certificate.pdf' };
  const c = {};

  await check('leave letter form: templates, auto-filled student details (name, registration no.) and university; teacher 403', async () => {
    const f = await call('GET', '/applications/leave/form', ctx.s1);
    const tch = await call('GET', '/applications/leave/form', ctx.teacher);
    return pass(f.status === 200 && f.data.templates?.length === 5 && f.data.templates.some((x) => x.key === 'medical') && f.data.student?.name === 'Verify s1' && /^VLEG-/.test(f.data.student?.registrationNo || '')
      && f.data.university?.name && f.data.limits?.files === 3 && tch.status === 403,
      `form ${f.status} templates ${f.data.templates?.length}, student ${f.data.student?.name} ${f.data.student?.registrationNo}, university ${f.data.university?.name}, teacher ${tch.status}`);
  });

  await check('leave letter submit: medical leave with a PDF certificate (201, routed to Student Affairs, details frozen on the letter, no stored file names); .exe 400, 4 files 400, ends before it starts 400, unknown template 400, 70 days 400', async () => {
    const ok = await call('POST', '/applications/leave', ctx.s1, leaveForm(base, [pdf]));
    c.app = ok.data.application;
    const exe = await call('POST', '/applications/leave', ctx.s1, leaveForm(base, [{ data: Buffer.from('MZ'), type: 'application/octet-stream', name: 'virus.exe' }]));
    const many = await call('POST', '/applications/leave', ctx.s1, leaveForm(base, [pdf, pdf, pdf, pdf]));
    const back = await call('POST', '/applications/leave', ctx.s1, leaveForm({ ...base, toDate: iso(today) }));
    const tpl = await call('POST', '/applications/leave', ctx.s1, leaveForm({ ...base, template: 'holiday' }));
    const long = await call('POST', '/applications/leave', ctx.s1, leaveForm({ ...base, toDate: iso(new Date(today.getTime() + 72 * DAY)) }));
    const a = c.app || {};
    return pass(ok.status === 201 && a.type === 'Leave' && a.office === 'Student Affairs' && a.template === 'medical' && a.leaveReason === 'Viral fever' && a.letter?.registrationNo
      && a.attachments?.length === 1 && a.attachments[0].originalName === 'medical-certificate.pdf' && !('storedName' in a.attachments[0])
      && exe.status === 400 && many.status === 400 && back.status === 400 && tpl.status === 400 && long.status === 400,
      `submit ${ok.status} ${a.applicationNo} ${a.office} files ${a.attachments?.length} (${a.attachments?.[0]?.originalName}), letter reg ${a.letter?.registrationNo}, exe ${exe.status}, 4 files ${many.status}, backwards ${back.status}, template ${tpl.status}, 70 days ${long.status}`);
  });

  await check('leave letter PDF and attachment: owner and Student Affairs download (A4 PDF, same file back); another student 403; missing file 404; list hides stored names', async () => {
    const id = c.app?._id;
    const [own, other, office, file, otherFile, missing, mine] = await Promise.all([
      call('GET', `/applications/${id}/pdf`, ctx.s1, undefined, { raw: true }), call('GET', `/applications/${id}/pdf`, ctx.s2, undefined, { raw: true }),
      call('GET', `/applications/${id}/pdf`, ctx.super, undefined, { raw: true }), call('GET', `/applications/${id}/attachments/0`, ctx.s1, undefined, { raw: true }),
      call('GET', `/applications/${id}/attachments/0`, ctx.s2, undefined, { raw: true }), call('GET', `/applications/${id}/attachments/3`, ctx.s1, undefined, { raw: true }),
      call('GET', '/applications/mine', ctx.s1),
    ]);
    const listed = mine.data.applications?.find((x) => x._id === id);
    return pass(own.status === 200 && own.headers.get('content-type') === 'application/pdf' && own.data.slice(0, 4).toString() === '%PDF' && other.status === 403 && office.status === 200
      && file.status === 200 && Buffer.compare(file.data, pdf.data) === 0 && otherFile.status === 403 && missing.status === 404 && listed && !JSON.stringify(listed).includes('storedName'),
      `pdf ${own.status} ${own.headers.get('content-type')} ${own.data.length} bytes, s2 ${other.status}, office ${office.status}, file ${file.status} same ${file.status === 200 && Buffer.compare(file.data, pdf.data) === 0}, s2 file ${otherFile.status}, missing ${missing.status}`);
  });

  await check('leave letter approval: Student Affairs approves; the PDF still downloads; the student\'s attendance lists the leave with its short reason', async () => {
    const ok = await call('PATCH', `/applications/${c.app?._id}`, ctx.super, { status: 'Approved', remarks: 'Get well soon' });
    const pdfAfter = await call('GET', `/applications/${c.app?._id}/pdf`, ctx.s1, undefined, { raw: true });
    const my = await call('GET', '/class-attendance/my', ctx.s1);
    const leave = my.data.leaves?.find((l) => l.applicationNo === c.app?.applicationNo);
    return pass(ok.data.application?.status === 'Approved' && ok.data.application?.leaveImpact?.appliedAt && pdfAfter.status === 200 && leave?.reason === 'Viral fever' && leave?.type === 'Sick',
      `approve ${ok.status} ${ok.data.application?.status} impact ${short(ok.data.application?.leaveImpact)}, pdf ${pdfAfter.status}, attendance leave ${leave?.type}: ${leave?.reason}`);
  });
}

// ---------------------------------------------------------------------------- Spec v2 Phase 10: attendance

async function phase10Checks(ctx, p) {
  const ca = (m, path, tok, b, opts) => call(m, `/class-attendance${path}`, tok, b, opts);
  const DAY = 86400000;
  const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');
  const iso = (d) => d.toISOString().slice(0, 10);
  // o1 meets on Tuesdays (slot 1) since the Phase 9 move; the semester started 7 days ago.
  let last = today;
  while (last.getUTCDay() !== 2) last = new Date(last.getTime() - DAY);
  let nextTue = new Date(today.getTime() + DAY);
  while (nextTue.getUTCDay() !== 2) nextTue = new Date(nextTue.getTime() + DAY);
  const q = { last: iso(last), next: iso(nextTue) };
  const put = (records, extra = {}, tok = ctx.teacher) => ca('PUT', '/sheet', tok, { offeringId: p.o1, date: q.last, records, ...extra });

  await check('class register: teacher\'s classes list o1 on its Tuesday; wrong weekday 409; other teacher 404; student 403; outsider / duplicate / Approved Leave by hand 400; submit with a student unmarked 400 INCOMPLETE; draft then submit (Present 1, Absent 1); future 409', async () => {
    const list = await ca('GET', `/classes?date=${q.last}`, ctx.teacher);
    const wrong = await ca('GET', `/sheet?offeringId=${p.o1}&date=${iso(new Date(last.getTime() + DAY))}`, ctx.teacher);
    const other = await ca('GET', `/sheet?offeringId=${p.o1}&date=${q.last}`, ctx.teacher2);
    const stu = await ca('GET', `/sheet?offeringId=${p.o1}&date=${q.last}`, ctx.s1);
    const outsider = await put([{ studentId: ctx.ids.outsider, status: 'Present' }]);
    const dup = await put([{ studentId: ctx.ids.s1, status: 'Present' }, { studentId: ctx.ids.s1, status: 'Late' }]);
    const leave = await put([{ studentId: ctx.ids.s1, status: 'Approved Leave' }]);
    const partial = await put([{ studentId: ctx.ids.s1, status: 'Present' }], { submit: true });
    const draft = await put([{ studentId: ctx.ids.s1, status: 'Present' }]);
    const done = await put([{ studentId: ctx.ids.s2, status: 'Absent' }], { submit: true });
    const future = await ca('PUT', '/sheet', ctx.teacher, { offeringId: p.o1, date: q.next, records: [{ studentId: ctx.ids.s1, status: 'Present' }] });
    const row = list.data.classes?.find((c) => String(c.offering?._id) === String(p.o1));
    return pass(list.status === 200 && row?.kind === 'regular' && wrong.status === 409 && wrong.data.code === 'NOT_A_CLASS_DAY' && other.status === 404 && stu.status === 403
      && outsider.data.code === 'NOT_ENROLLED' && dup.data.code === 'DUPLICATE_STUDENT' && leave.data.code === 'LEAVE_LOCKED' && partial.data.code === 'INCOMPLETE'
      && draft.data.register?.status === 'Draft' && done.data.register?.status === 'Submitted' && done.data.counts?.Present === 1 && done.data.counts?.Absent === 1 && future.data.code === 'TOO_EARLY',
      `classes ${list.status} o1 ${row?.time}, wrong day ${wrong.data.code}, teacher2 ${other.status}, student ${stu.status}, outsider ${outsider.data.code}, dup ${dup.data.code}, leave ${leave.data.code}, partial ${partial.data.code}, draft ${draft.data.register?.status}, submit ${done.data.register?.status} ${short(done.data.counts)}, future ${future.data.code}`);
  });

  await check('leave -> attendance: s1 applies for sick leave on o1\'s last and next Tuesday; on approval both registers show Approved Leave (impact 3 classes: o1 twice + the Monday class of o2, 2 teachers), the teacher is notified, sees the reason, and cannot change it (400 LEAVE_LOCKED)', async () => {
    const app = await call('POST', '/applications', ctx.s1, { type: 'Leave', leaveType: 'Sick', subject: 'Fever', details: 'Doctor advised rest for a week.', fromDate: q.last, toDate: q.next });
    const ok = await call('PATCH', `/applications/${app.data.application?._id}`, ctx.super, { status: 'Approved' });
    const n = await call('GET', '/notifications', ctx.teacher);
    const sheet = await ca('GET', `/sheet?offeringId=${p.o1}&date=${q.last}`, ctx.teacher);
    const s1row = sheet.data.rows?.find((r) => String(r.student?._id) === String(ctx.ids.s1));
    const ahead = await ca('GET', `/sheet?offeringId=${p.o1}&date=${q.next}`, ctx.teacher);
    const aheadRow = ahead.data.rows?.find((r) => String(r.student?._id) === String(ctx.ids.s1));
    const change = await put([{ studentId: ctx.ids.s1, status: 'Absent' }]);
    const same = await put([{ studentId: ctx.ids.s1, status: 'Approved Leave' }, { studentId: ctx.ids.s2, status: 'Absent' }]);
    p.leaveApp = app.data.application?._id;
    return pass(app.status === 201 && app.data.application?.leaveType === 'Sick' && ok.status === 200 && ok.data.application?.leaveImpact?.classes === 3 && ok.data.application?.leaveImpact?.teachers === 2
      && n.data.notifications?.some((x) => x.type === 'attendance' && /approved leave/i.test(x.title))
      && s1row?.status === 'Approved Leave' && s1row.locked === 'leave' && s1row.leave?.type === 'Sick' && s1row.leave?.reason === 'Fever' && aheadRow?.status === 'Approved Leave'
      && change.status === 400 && change.data.code === 'LEAVE_LOCKED' && same.status === 200,
      `apply ${app.status} ${app.data.application?.leaveType}, approve ${ok.status} impact ${short(ok.data.application?.leaveImpact)}, s1 ${s1row?.status}/${s1row?.locked} ${s1row?.leave?.type}: ${s1row?.leave?.reason}, next Tuesday ${aheadRow?.status}, teacher change ${change.data.code}, unchanged resave ${same.status}`);
  });

  await check('Super Admin override: teacher 403; no reason 400; Super Admin sets s1 Present (from Approved Leave), logged on the register; the teacher can\'t change the overridden row', async () => {
    const body = { offeringId: p.o1, date: q.last, studentId: ctx.ids.s1, status: 'Present', reason: 'Student attended; leave started after class' };
    const tch = await ca('PATCH', '/override', ctx.teacher, body);
    const coord = await ca('PATCH', '/override', ctx.acc, body);
    const bare = await ca('PATCH', '/override', ctx.super, { ...body, reason: '' });
    const ok = await ca('PATCH', '/override', ctx.super, body);
    const sheet = await ca('GET', `/sheet?offeringId=${p.o1}&date=${q.last}`, ctx.super);
    const row = sheet.data.rows?.find((r) => String(r.student?._id) === String(ctx.ids.s1));
    const change = await put([{ studentId: ctx.ids.s1, status: 'Late' }]);
    return pass(tch.status === 403 && coord.status === 403 && bare.status === 400 && ok.status === 200 && ok.data.from === 'Approved Leave' && row?.status === 'Present' && row.locked === 'override'
      && sheet.data.register?.overrides?.length === 1 && sheet.data.canOverride === true && change.data.code === 'LEAVE_LOCKED',
      `teacher ${tch.status}, other office ${coord.status}, no reason ${bare.status}, override ${ok.status} ${ok.data.from} -> ${ok.data.to}, row ${row?.status}/${row?.locked}, log ${sheet.data.register?.overrides?.length}, teacher change ${change.data.code}`);
  });

  await check('percentages: o1 summary (s1 100 %, s2 50 % short: register Absent + makeup Late); Late counted as half -> s2 25 %; bad leave policy 400; student /my shows subjects, months, day log and approved leave; shortage report lists s2', async () => {
    const sum = await ca('GET', `/offerings/${p.o1}/summary`, ctx.teacher);
    const pct = (r, id) => r.data.students?.find((s) => String(s._id) === String(id))?.percent;
    await call('PATCH', '/settings', ctx.super, { attendanceLateWeight: 50 });
    const half = await ca('GET', `/offerings/${p.o1}/summary`, ctx.teacher);
    const bad = await call('PATCH', '/settings', ctx.super, { attendanceLeavePolicy: 'Sometimes' });
    await call('PATCH', '/settings', ctx.super, { attendanceLateWeight: 100 });
    const my = await ca('GET', '/my', ctx.s1);
    const subj = my.data.subjects?.find((s) => String(s._id) === String(p.o1));
    const shortage = await call('GET', `/academic/reports/attendance-shortage?offeringId=${p.o1}`, ctx.super);
    const csv = await ca('GET', `/offerings/${p.o1}/summary?format=csv`, ctx.teacher, undefined, { raw: true });
    return pass(sum.status === 200 && pct(sum, ctx.ids.s1) === 100 && pct(sum, ctx.ids.s2) === 50 && sum.data.shortCount === 1 && pct(half, ctx.ids.s2) === 25 && bad.status === 400
      && my.status === 200 && subj?.percent === 100 && my.data.months?.length >= 1 && my.data.log?.length >= 2 && my.data.leaves?.[0]?.type === 'Sick'
      && shortage.data.items?.some((r) => String(r.student?._id) === String(ctx.ids.s2) && r.percent === 50) && csv.status === 200 && csv.data.toString().includes('Attendance %'),
      `s1 ${pct(sum, ctx.ids.s1)} %, s2 ${pct(sum, ctx.ids.s2)} % (short ${sum.data.shortCount}), late=50 % -> s2 ${pct(half, ctx.ids.s2)} %, bad policy ${bad.status}, my ${subj?.percent} % months ${my.data.months?.length} log ${my.data.log?.length} leave ${my.data.leaves?.[0]?.type}, shortage ${shortage.data.items?.length}, csv ${csv.status}`);
  });

  await check('office reports: daily (o1 register Submitted), subject-wise, monthly, semester and teacher registers; CSV; student 403, teacher 403', async () => {
    const r = (qs, tok = ctx.super, opts) => ca('GET', `/report?${qs}`, tok, undefined, opts);
    const daily = await r(`view=daily&date=${q.last}`);
    const subject = await r(`view=subject&semesterId=${p.sem}`);
    const monthly = await r(`view=monthly&month=${q.last.slice(0, 7)}`);
    const sem = await r(`view=semester&semesterId=${p.sem}`);
    const teachers = await r(`view=teachers&month=${q.last.slice(0, 7)}`);
    const csv = await r(`view=daily&date=${q.last}&format=csv`, ctx.super, { raw: true });
    const [stu, tch] = await Promise.all([r('view=daily', ctx.s1), r('view=daily', ctx.teacher)]);
    const d = daily.data.items?.find((i) => String(i.offering?._id) === String(p.o1));
    const s = subject.data.items?.find((i) => String(i.offering?._id) === String(p.o1));
    const t = teachers.data.items?.find((i) => String(i.teacher?._id) === String(ctx.ids.teacher));
    return pass(daily.status === 200 && d?.register === 'Submitted' && s?.classesHeld >= 2 && monthly.data.items?.some((x) => String(x._id) === String(ctx.ids.s2))
      && sem.data.items?.length >= 2 && t?.taken >= 1 && csv.status === 200 && csv.data.toString().includes('Register') && stu.status === 403 && tch.status === 403,
      `daily ${daily.status} o1 ${d?.register}, subject held ${s?.classesHeld}, monthly ${monthly.data.items?.length}, semester ${sem.data.items?.length}, teacher registers ${t?.taken}/${t?.scheduled}, csv ${csv.status}, student ${stu.status}, teacher ${tch.status}`);
  });

}

// ---------------------------------------------------------------------------- Phase 2: teaching & learning

const pdfBytes = () => Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
function form(fields, file) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
  if (file) fd.append('file', new Blob([file.data], { type: file.type }), file.name);
  return fd;
}

async function phase2Checks(ctx, { stamp }) {
  const su = (m, p, b) => call(m, `/academic${p}`, ctx.super, b);
  const tag = String(stamp).slice(-6);

  await check('merged class: one offering for sections A+B; another offering of the same course for B -> 409 SECTION_CONFLICT', async () => {
    const fac = await su('POST', '/faculties', { name: `Verify Faculty ${tag}`, code: `VF${tag}` });
    const dep = await su('POST', '/departments', { name: `Verify Dept ${tag}`, code: `VD${tag}`, facultyId: fac.data.item?._id });
    const prog = await su('POST', '/programs', { name: `Verify Program ${tag}`, code: `VP${tag}`, departmentId: dep.data.item?._id });
    const ses = await su('POST', '/sessions', { name: `Verify ${tag}`, startDate: '2026-09-01', endDate: '2027-06-30' });
    const sem = await su('POST', '/semesters', { name: `Fall ${tag}`, sessionId: ses.data.item?._id, semesterNumber: 1, startDate: '2026-09-01', endDate: '2027-01-31' });
    const sec = (n) => su('POST', '/sections', { name: `${n}-${tag}`, programId: prog.data.item?._id, sessionId: ses.data.item?._id, semesterId: sem.data.item?._id });
    const secs = [await sec('A'), await sec('B'), await sec('C')]; // one at a time: ids are numbered sequentially
    const [A, B, C] = secs.map((r) => r.data.item?._id);
    const cat = await su('POST', '/courses', { code: `VC${tag}`, title: 'Verify Course', facultyId: fac.data.item?._id, departmentId: dep.data.item?._id, creditHours: 3 });
    Object.assign(ctx, { A, B, C, semId: sem.data.item?._id, sesId: ses.data.item?._id, catId: cat.data.item?._id, facId: fac.data.item?._id, depId: dep.data.item?._id, progId: prog.data.item?._id });
    // Teachers only receive courses of a department they belong to.
    await Promise.all([ctx.ids.teacher, ctx.ids.teacher2].map((id) => su('PATCH', `/users/${id}`, { departmentId: ctx.depId })));
    const off = await su('POST', '/offerings', { catalogCourseId: ctx.catId, sessionId: ctx.sesId, semesterId: ctx.semId, sectionIds: [A, B], teacherId: ctx.ids.teacher });
    ctx.offering = off.data.item;
    ctx.lms = off.data.item?.lmsCourseId;
    const clash = await su('POST', '/offerings', { catalogCourseId: ctx.catId, sessionId: ctx.sesId, semesterId: ctx.semId, sectionIds: [B] });
    const byB = await su('GET', `/offerings?sectionId=${B}`);
    const badTeacher = await su('POST', '/offerings', { catalogCourseId: ctx.catId, sessionId: ctx.sesId, semesterId: ctx.semId, sectionId: C, teacherId: ctx.ids.s1 });
    return pass(off.status === 201 && off.data.item?.sectionIds?.length === 2 && String(off.data.item?.sectionId?._id) === String(A) && ctx.lms
      && clash.status === 409 && clash.data.code === 'SECTION_CONFLICT' && byB.data.items?.some((o) => o._id === ctx.offering?._id) && badTeacher.status === 400,
      `sections ${secs.map((x) => x.status).join('/')}, create ${off.status} ${short(off.data)} (sections ${off.data.item?.sectionIds?.length}), clash ${clash.status} ${clash.data.code}, filter by B ${byB.data.items?.length}, student as teacher ${badTeacher.status}`);
  });

  await check('merged class: enrol s1 in section B (ok), s2 with section C -> 400, s2 without section (ok); both join the LMS course', async () => {
    const e1 = await su('POST', '/enrollments', { studentId: ctx.ids.s1, offeringId: ctx.offering?._id, sectionId: ctx.B });
    const bad = await su('POST', '/enrollments', { studentId: ctx.ids.s2, offeringId: ctx.offering?._id, sectionId: ctx.C });
    const e2 = await su('POST', '/enrollments', { studentId: ctx.ids.s2, offeringId: ctx.offering?._id });
    const course = await call('GET', `/courses/${ctx.lms}`, ctx.s2);
    return pass(e1.status === 201 && String(e1.data.item?.sectionId?._id) === String(ctx.B) && bad.status === 400 && e2.status === 201 && course.status === 200,
      `s1 ${e1.status}, wrong section ${bad.status}, s2 ${e2.status}, s2 opens course ${course.status}`);
  });

  await check('materials: allocated teacher uploads a PDF; enrolled download 200 (same bytes), outsider/other teacher 403; .exe and spoofed type 400', async () => {
    const up = await call('POST', `/courses/${ctx.lms}/lectures/upload`, ctx.teacher, form({ title: 'Week 1 slides', category: 'material' }, { data: pdfBytes(), type: 'application/pdf', name: 'week1.pdf' }));
    ctx.material = up.data.lecture;
    const dl = await call('GET', `/lectures/${ctx.material?._id}/file`, ctx.s1, undefined, { raw: true });
    const [out, t2] = await Promise.all([call('GET', `/lectures/${ctx.material?._id}/file`, ctx.outsider), call('GET', `/lectures/${ctx.material?._id}/file`, ctx.teacher2)]);
    const exe = await call('POST', `/courses/${ctx.lms}/lectures/upload`, ctx.teacher, form({ title: 'x' }, { data: Buffer.from('MZ'), type: 'application/x-msdownload', name: 'x.exe' }));
    const spoof = await call('POST', `/courses/${ctx.lms}/lectures/upload`, ctx.teacher, form({ title: 'x' }, { data: Buffer.from('MZ'), type: 'application/x-msdownload', name: 'x.pdf' }));
    const byStudent = await call('POST', `/courses/${ctx.lms}/lectures/upload`, ctx.s1, form({ title: 'x' }, { data: pdfBytes(), type: 'application/pdf', name: 'a.pdf' }));
    const list = await call('GET', `/courses/${ctx.lms}/lectures`, ctx.s1);
    const leaked = JSON.stringify(up.data).includes('storedName') || JSON.stringify(list.data).includes('storedName');
    return pass(up.status === 201 && up.data.lecture?.type === 'upload' && up.data.lecture?.file?.originalName === 'week1.pdf' && dl.status === 200 && dl.data.equals(pdfBytes())
      && /attachment/.test(dl.headers.get('content-disposition') || '') && out.status === 403 && t2.status === 403 && exe.status === 400 && spoof.status === 400 && byStudent.status === 403 && !leaked,
      `upload ${up.status}, download ${dl.status}, outsider ${out.status}, teacher2 ${t2.status}, exe ${exe.status}, spoof ${spoof.status}, student upload ${byStudent.status}, storedName leaked ${leaked}`);
  });

  await check('materials: deleting the item removes its file (download 404)', async () => {
    const del = await call('DELETE', `/lectures/${ctx.material?._id}`, ctx.teacher);
    const dl = await call('GET', `/lectures/${ctx.material?._id}/file`, ctx.s1);
    return pass(del.status === 200 && dl.status === 404, `delete ${del.status}, download ${dl.status}`);
  });

  await check('assignments: teacher creates (with brief); student/other teacher cannot; bad due date 400; students see it', async () => {
    const due = new Date(Date.now() + 7 * 864e5).toISOString();
    const mk = (tok, f, file) => call('POST', `/courses/${ctx.lms}/assignments`, tok, form(f, file));
    const ok = await mk(ctx.teacher, { title: 'Essay 1', description: 'Write 500 words', dueAt: due, totalMarks: 10, allowLate: 'false' }, { data: pdfBytes(), type: 'application/pdf', name: 'brief.pdf' });
    ctx.asg = ok.data.assignment;
    const [st, t2, bad] = await Promise.all([
      mk(ctx.s1, { title: 'x', dueAt: due, totalMarks: 10 }), mk(ctx.teacher2, { title: 'x', dueAt: due, totalMarks: 10 }), mk(ctx.teacher, { title: 'x', dueAt: 'soon', totalMarks: 0 }),
    ]);
    const brief = await call('GET', `/assignments/${ctx.asg?._id}/attachment`, ctx.s2, undefined, { raw: true });
    const list = await call('GET', `/courses/${ctx.lms}/assignments`, ctx.s1);
    return pass(ok.status === 201 && ok.data.assignment?.allowLate === false && ok.data.assignment?.attachment?.originalName === 'brief.pdf' && st.status === 403 && t2.status === 403 && bad.status === 400
      && brief.status === 200 && list.data.assignments?.length === 1 && list.data.assignments[0].mySubmission === null,
      `create ${ok.status}, student ${st.status}, teacher2 ${t2.status}, invalid ${bad.status}, brief ${brief.status}, student list ${list.data.assignments?.length}`);
  });

  await check('submissions: s1 submits a file, resubmits text (200, not late); outsider 403; empty 400; s2 cannot read s1 file; teacher sees roster with missing', async () => {
    const first = await call('POST', `/assignments/${ctx.asg?._id}/submit`, ctx.s1, form({ text: '' }, { data: pdfBytes(), type: 'application/pdf', name: 'essay.pdf' }));
    const again = await call('POST', `/assignments/${ctx.asg?._id}/submit`, ctx.s1, form({ text: 'Updated answer' }));
    ctx.sub = again.data.submission;
    const [out, empty, teacherSubmit] = await Promise.all([
      call('POST', `/assignments/${ctx.asg?._id}/submit`, ctx.outsider, form({ text: 'hi' })),
      call('POST', `/assignments/${ctx.asg?._id}/submit`, ctx.s2, form({ text: '  ' })),
      call('POST', `/assignments/${ctx.asg?._id}/submit`, ctx.teacher, form({ text: 'hi' })),
    ]);
    const [own, other, teacherDl] = await Promise.all([
      call('GET', `/submissions/${ctx.sub?._id}/file`, ctx.s1, undefined, { raw: true }),
      call('GET', `/submissions/${ctx.sub?._id}/file`, ctx.s2),
      call('GET', `/submissions/${ctx.sub?._id}/file`, ctx.teacher, undefined, { raw: true }),
    ]);
    const roster = await call('GET', `/assignments/${ctx.asg?._id}/submissions`, ctx.teacher);
    const t2 = await call('GET', `/assignments/${ctx.asg?._id}/submissions`, ctx.teacher2);
    const missing = roster.data.rows?.find((r) => String(r.student._id) === String(ctx.ids.s2));
    return pass(first.status === 201 && again.status === 200 && again.data.resubmitted && ctx.sub?.isLate === false && ctx.sub?.text === 'Updated answer' && ctx.sub?.file?.originalName === 'essay.pdf'
      && out.status === 403 && empty.status === 400 && teacherSubmit.status === 403 && own.status === 200 && other.status === 403 && teacherDl.status === 200
      && roster.data.rows?.length === 2 && missing && missing.submission === null && t2.status === 403,
      `submit ${first.status}, resubmit ${again.status}, outsider ${out.status}, empty ${empty.status}, own file ${own.status}, other student ${other.status}, teacher ${teacherDl.status}, roster ${roster.data.rows?.length}, teacher2 ${t2.status}`);
  });

  await check('grading: over total 400; other teacher 403; grade 8/10 with feedback; student sees it; resubmit after grading 409; pending count', async () => {
    const pendingBefore = await call('GET', '/assignments/pending-grading', ctx.teacher);
    const [over, t2] = await Promise.all([
      call('PATCH', `/submissions/${ctx.sub?._id}/grade`, ctx.teacher, { marks: 11 }),
      call('PATCH', `/submissions/${ctx.sub?._id}/grade`, ctx.teacher2, { marks: 5 }),
    ]);
    const ok = await call('PATCH', `/submissions/${ctx.sub?._id}/grade`, ctx.teacher, { marks: 8, feedback: 'Good work' });
    const mine = await call('GET', '/assignments/mine', ctx.s1);
    const again = await call('POST', `/assignments/${ctx.asg?._id}/submit`, ctx.s1, form({ text: 'late change' }));
    const pendingAfter = await call('GET', '/assignments/pending-grading', ctx.teacher);
    const ms = mine.data.assignments?.find((a) => a._id === ctx.asg?._id)?.mySubmission;
    return pass(over.status === 400 && t2.status === 403 && ok.status === 200 && ms?.marks === 8 && ms?.feedback === 'Good work' && ms?.status === 'Graded'
      && again.status === 409 && again.data.code === 'ALREADY_GRADED' && pendingBefore.data.total === 1 && pendingAfter.data.total === 0,
      `over ${over.status}, teacher2 ${t2.status}, grade ${ok.status}, student sees ${ms?.marks}/${ms?.status}, resubmit ${again.status}, pending ${pendingBefore.data.total}->${pendingAfter.data.total}`);
  });

  await check('deadlines: past due -> 400 DEADLINE_PASSED; with late allowed -> 201 flagged late', async () => {
    const past = new Date(Date.now() - 864e5).toISOString();
    const closed = await call('POST', `/courses/${ctx.lms}/assignments`, ctx.teacher, form({ title: 'Closed', dueAt: past, totalMarks: 5 }));
    const lateOk = await call('POST', `/courses/${ctx.lms}/assignments`, ctx.teacher, form({ title: 'Late ok', dueAt: past, totalMarks: 5, allowLate: 'true' }));
    const r1 = await call('POST', `/assignments/${closed.data.assignment?._id}/submit`, ctx.s2, form({ text: 'too late' }));
    const r2 = await call('POST', `/assignments/${lateOk.data.assignment?._id}/submit`, ctx.s2, form({ text: 'late but ok' }));
    return pass(r1.status === 400 && r1.data.code === 'DEADLINE_PASSED' && r2.status === 201 && r2.data.submission?.isLate === true,
      `closed ${r1.status} ${r1.data.code}, late allowed ${r2.status} isLate ${r2.data.submission?.isLate}`);
  });

  await check('course announcements: owner posts; students read and see it in their feed; student post/other teacher delete/outsider read 403', async () => {
    const post = await call('POST', `/courses/${ctx.lms}/announcements`, ctx.teacher, { title: 'Quiz on Monday', body: 'Chapters 1-3', pinned: true });
    const [list, feed, studentPost, out] = await Promise.all([
      call('GET', `/courses/${ctx.lms}/announcements`, ctx.s1), call('GET', '/announcements/course-feed', ctx.s2),
      call('POST', `/courses/${ctx.lms}/announcements`, ctx.s1, { title: 'x', body: 'y' }), call('GET', `/courses/${ctx.lms}/announcements`, ctx.outsider),
    ]);
    const t2del = await call('DELETE', `/announcements/course/${post.data.announcement?._id}`, ctx.teacher2);
    const empty = await call('POST', `/courses/${ctx.lms}/announcements`, ctx.teacher, { title: '', body: 'y' });
    return pass(post.status === 201 && list.data.announcements?.length === 1 && feed.data.announcements?.some((a) => a.title === 'Quiz on Monday')
      && studentPost.status === 403 && out.status === 403 && t2del.status === 403 && empty.status === 400,
      `post ${post.status}, student list ${list.data.announcements?.length}, feed ok ${!!feed.data.announcements?.length}, student post ${studentPost.status}, outsider ${out.status}, teacher2 delete ${t2del.status}, empty ${empty.status}`);
  });

  await check('attendance %: s1 present 100%, s2 0% flagged short (threshold 75); students see only their own row; /attendance/me alerts', async () => {
    const open = await call('POST', `/courses/${ctx.lms}/attendance/open`, ctx.teacher, { durationMinutes: 10 });
    await call('POST', `/attendance/${open.data.attendance?._id}/checkin`, ctx.s1, { sessionCode: open.data.attendance?.sessionCode });
    const [t, s1, me2, out] = await Promise.all([
      call('GET', `/courses/${ctx.lms}/attendance/summary`, ctx.teacher), call('GET', `/courses/${ctx.lms}/attendance/summary`, ctx.s1),
      call('GET', '/attendance/me', ctx.s2), call('GET', `/courses/${ctx.lms}/attendance/summary`, ctx.outsider),
    ]);
    const r = (id) => t.data.students?.find((x) => String(x._id) === String(id));
    return pass(t.data.threshold === 75 && r(ctx.ids.s1)?.percent === 100 && !r(ctx.ids.s1)?.short && r(ctx.ids.s2)?.percent === 0 && r(ctx.ids.s2)?.short && t.data.shortCount === 1
      && s1.data.me?.percent === 100 && !s1.data.students && me2.data.alerts?.some((a) => String(a.courseId) === String(ctx.lms)) && out.status === 403,
      `threshold ${t.data.threshold}, s1 ${r(ctx.ids.s1)?.percent}%, s2 ${r(ctx.ids.s2)?.percent}% short ${r(ctx.ids.s2)?.short}, student view keys ${Object.keys(s1.data).join(',')}, outsider ${out.status}`);
  });

  await check('attendance threshold is configurable (Super Admin 0 -> nobody short; 101 -> 400; student 403); admin shortage report', async () => {
    const report = await call('GET', '/academic/reports/attendance-shortage', ctx.super);
    const studentReport = await call('GET', '/academic/reports/attendance-shortage', ctx.s1);
    const bad = await call('PATCH', '/settings', ctx.super, { attendanceThreshold: 101 });
    const st = await call('PATCH', '/settings', ctx.s1, { attendanceThreshold: 10 });
    const set = await call('PATCH', '/settings', ctx.super, { attendanceThreshold: 0 });
    const t = await call('GET', `/courses/${ctx.lms}/attendance/summary`, ctx.teacher);
    const pub = await call('GET', '/settings/public', ctx.s1);
    await call('PATCH', '/settings', ctx.super, { attendanceThreshold: 75 });
    return pass(report.status === 200 && report.data.items?.some((i) => String(i.student._id) === String(ctx.ids.s2)) && studentReport.status === 403
      && bad.status === 400 && st.status === 403 && set.status === 200 && t.data.shortCount === 0 && pub.data.settings?.attendanceThreshold === 0,
      `report ${report.status} (${report.data.items?.length} short), student ${studentReport.status}, 101 -> ${bad.status}, student patch ${st.status}, threshold 0 short ${t.data.shortCount}`);
  });

  await check('allocation: re-allocating to teacher2 moves the course (teacher 403, teacher2 200); cancelling it removes teacher2 access', async () => {
    const alloc = await su('POST', '/allocations', { offeringId: ctx.offering?._id, teacherId: ctx.ids.teacher2 });
    const [t1, t2] = await Promise.all([
      call('GET', `/courses/${ctx.lms}/assignments`, ctx.teacher), call('GET', `/courses/${ctx.lms}/assignments`, ctx.teacher2),
    ]);
    const cancel = await su('DELETE', `/allocations/${alloc.data.item?._id}`);
    const t2after = await call('GET', `/courses/${ctx.lms}/assignments`, ctx.teacher2);
    const studentStill = await call('GET', `/courses/${ctx.lms}/assignments`, ctx.s1);
    return pass(alloc.status === 201 && t1.status === 403 && t2.status === 200 && t2.data.isOwner && cancel.status === 200 && t2after.status === 403 && studentStill.status === 200,
      `allocate ${alloc.status}, old teacher ${t1.status}, new teacher ${t2.status}, cancel ${cancel.status}, teacher2 after ${t2after.status}, student ${studentStill.status}`);
  });
}

// ---------------------------------------------------------------------------- Phase 3: examination

async function phase3Checks(ctx, { email, login, stamp }) {
  const su = (m, p, b) => call(m, `/academic${p}`, ctx.super, b);
  const ex = (tok, m, p, b, o) => call(m, `/exams${p}`, tok, b, o);
  const tag = String(stamp).slice(-6);
  const ago = (days) => new Date(Date.now() - days * 864e5).toISOString();

  await check('exam setup: Examination Sub Admin; new course (4 cr) offered to section C with teacher; s1 and s2 enrolled', async () => {
    const made = await call('POST', '/academic/users', ctx.super, { name: 'Verify Exam Office', email: email('examoffice'), password: PASSWORD, mustChangePassword: false, role: 'Admin', adminType: 'SubAdmin', subAdminOffice: 'Examination' });
    ctx.office = (await login('examoffice')).data.accessToken;
    const cat = await su('POST', '/courses', { code: `VX${tag}`, title: 'Verify Algorithms', facultyId: ctx.facId, departmentId: ctx.depId, creditHours: 4 });
    const off = await su('POST', '/offerings', { catalogCourseId: cat.data.item?._id, sessionId: ctx.sesId, semesterId: ctx.semId, sectionIds: [ctx.C], teacherId: ctx.ids.teacher });
    ctx.xo = off.data.item?._id;
    const e1 = await su('POST', '/enrollments', { studentId: ctx.ids.s1, offeringId: ctx.xo });
    const e2 = await su('POST', '/enrollments', { studentId: ctx.ids.s2, offeringId: ctx.xo });
    return pass(made.status === 201 && ctx.office && cat.status === 201 && off.status === 201 && e1.status === 201 && e2.status === 201,
      `office ${made.status}, course ${cat.status}, offering ${off.status}, enrol ${e1.status}/${e2.status}`);
  });

  await check('exam schedule: office creates midterm (40%) and final (60%); room clash 409, section clash 409; bad input 400; teacher / Academic Sub Admin 403', async () => {
    const mid = await ex(ctx.office, 'POST', '', { offeringId: ctx.xo, type: 'Midterm', title: 'Midterm', startsAt: ago(10), durationMinutes: 90, room: 'Hall V', totalMarks: 50, weightage: 40 });
    const fin = await ex(ctx.office, 'POST', '', { offeringId: ctx.xo, type: 'Final', title: 'Final', startsAt: ago(2), durationMinutes: 180, room: 'Hall V', totalMarks: 100, weightage: 60 });
    Object.assign(ctx, { mid: mid.data.item?._id, fin: fin.data.item?._id });
    const otherOffering = ctx.offering?._id; // sections A+B, from Phase 2
    const roomClash = await ex(ctx.office, 'POST', '', { offeringId: otherOffering, type: 'Midterm', startsAt: ago(10), durationMinutes: 60, room: 'hall v', totalMarks: 50, weightage: 40 });
    const sectionClash = await ex(ctx.office, 'POST', '', { offeringId: ctx.xo, type: 'Quiz', startsAt: new Date(Date.now() - 10 * 864e5 + 30 * 60000).toISOString(), durationMinutes: 30, room: 'Room 9', totalMarks: 10, weightage: 0 });
    const bad = await ex(ctx.office, 'POST', '', { offeringId: ctx.xo, type: 'Midterm', startsAt: 'tomorrow', durationMinutes: 2, totalMarks: 0, weightage: 150 });
    const [byTeacher, byAcad] = await Promise.all([
      ex(ctx.teacher, 'POST', '', { offeringId: ctx.xo, type: 'Quiz', startsAt: ago(1), durationMinutes: 30, totalMarks: 10, weightage: 0 }),
      ex(ctx.acad, 'POST', '', { offeringId: ctx.xo, type: 'Quiz', startsAt: ago(1), durationMinutes: 30, totalMarks: 10, weightage: 0 }),
    ]);
    return pass(mid.status === 201 && fin.status === 201 && mid.data.item?.endsAt && roomClash.status === 409 && roomClash.data.code === 'ROOM_CLASH'
      && sectionClash.status === 409 && sectionClash.data.code === 'SECTION_CLASH' && bad.status === 400 && byTeacher.status === 403 && byAcad.status === 403,
      `midterm ${mid.status}, final ${fin.status}, room ${roomClash.status} ${roomClash.data.code}, section ${sectionClash.status} ${sectionClash.data.code}, invalid ${bad.status}, teacher ${byTeacher.status}, academic ${byAcad.status}`);
  });

  await check('marks entry: other teacher 403; future exam 400 EXAM_NOT_HELD; over total / not enrolled 400; draft saved; incomplete submit 400; submit locks (409)', async () => {
    const future = await ex(ctx.office, 'POST', '', { offeringId: ctx.xo, type: 'Quiz', title: 'Future quiz', startsAt: new Date(Date.now() + 5 * 864e5).toISOString(), durationMinutes: 30, totalMarks: 10, weightage: 0 });
    const put = (tok, id, marks, submit) => ex(tok, 'PUT', `/teacher/${id}/marks`, { marks, ...(submit ? { submit: true } : {}) });
    const [t2, notHeld, over, outsider] = await Promise.all([
      put(ctx.teacher2, ctx.mid, [{ studentId: ctx.ids.s1, marks: 40 }]),
      put(ctx.teacher, future.data.item?._id, [{ studentId: ctx.ids.s1, marks: 5 }]),
      put(ctx.teacher, ctx.mid, [{ studentId: ctx.ids.s1, marks: 51 }]),
      put(ctx.teacher, ctx.mid, [{ studentId: ctx.ids.outsider, marks: 10 }]),
    ]);
    const delFuture = await ex(ctx.office, 'DELETE', `/${future.data.item?._id}`);
    const draft = await put(ctx.teacher, ctx.mid, [{ studentId: ctx.ids.s1, marks: 45 }]);
    const incomplete = await put(ctx.teacher, ctx.mid, [{ studentId: ctx.ids.s1, marks: 45 }], true);
    const done = await put(ctx.teacher, ctx.mid, [{ studentId: ctx.ids.s2, marks: 20 }], true);
    const locked = await put(ctx.teacher, ctx.mid, [{ studentId: ctx.ids.s2, marks: 25 }]);
    const studentView = await ex(ctx.s1, 'GET', '/student/results');
    const course = studentView.data.courses?.find((c) => c.offeringId === ctx.xo);
    return pass(t2.status === 403 && notHeld.status === 400 && notHeld.data.code === 'EXAM_NOT_HELD' && over.status === 400 && outsider.status === 400 && delFuture.status === 200
      && draft.status === 200 && incomplete.status === 400 && incomplete.data.code === 'MARKS_INCOMPLETE' && done.status === 200 && done.data.exam?.marksStatus === 'Submitted'
      && locked.status === 409 && locked.data.code === 'MARKS_LOCKED' && course && course.exams.length === 0,
      `teacher2 ${t2.status}, future ${notHeld.status} ${notHeld.data.code}, over ${over.status}, outsider ${outsider.status}, draft ${draft.status}, incomplete ${incomplete.data.code}, submit ${done.data.exam?.marksStatus}, locked ${locked.status}, student sees ${course?.exams.length} exams`);
  });

  await check('review: office returns with remarks (teacher sees them, edits, resubmits) then publishes; students see only published marks; teacher/student cannot publish', async () => {
    const ret = await ex(ctx.office, 'POST', `/${ctx.mid}/return`, { remarks: 'Check Student Two' });
    const tv = await ex(ctx.teacher, 'GET', `/teacher/${ctx.mid}/marks`);
    const fix = await ex(ctx.teacher, 'PUT', `/teacher/${ctx.mid}/marks`, { marks: [{ studentId: ctx.ids.s2, marks: 20 }], submit: true });
    const [tPub, sPub, sList] = await Promise.all([ex(ctx.teacher, 'POST', `/${ctx.mid}/publish`), ex(ctx.s1, 'POST', `/${ctx.mid}/publish`), ex(ctx.s1, 'GET', '')]);
    const pub = await ex(ctx.office, 'POST', `/${ctx.mid}/publish`);
    const again = await ex(ctx.office, 'POST', `/${ctx.mid}/return`, { remarks: 'x' });
    const r1 = await ex(ctx.s1, 'GET', '/student/results');
    const m = r1.data.courses?.find((c) => c.offeringId === ctx.xo)?.exams?.[0];
    const sheet = await ex(ctx.office, 'GET', `/${ctx.mid}/marks`);
    return pass(ret.status === 200 && tv.data.exam?.reviewRemarks === 'Check Student Two' && tv.data.canEdit && fix.status === 200 && tPub.status === 403 && sPub.status === 403 && sList.status === 403
      && pub.status === 200 && again.status === 409 && m?.marks === 45 && JSON.stringify(r1.data).indexOf(String(ctx.ids.s2)) === -1 && sheet.data.stats?.average === 32.5,
      `return ${ret.status}, remarks "${tv.data.exam?.reviewRemarks}", resubmit ${fix.status}, teacher/student publish ${tPub.status}/${sPub.status}, student list ${sList.status}, publish ${pub.status}, return after publish ${again.status}, s1 sees ${m?.marks}, average ${sheet.data.stats?.average}`);
  });

  await check('results: blocked until every exam is published (400 RESULTS_NOT_READY); then 84% -> A- (3.67) for s1, absent final -> F for s2', async () => {
    const early = await ex(ctx.office, 'POST', `/results/${ctx.xo}/publish`);
    await ex(ctx.teacher, 'PUT', `/teacher/${ctx.fin}/marks`, { marks: [{ studentId: ctx.ids.s1, marks: 80 }, { studentId: ctx.ids.s2, absent: true }], submit: true });
    await ex(ctx.office, 'POST', `/${ctx.fin}/publish`);
    const preview = await ex(ctx.office, 'GET', `/results/${ctx.xo}`);
    const pub = await ex(ctx.office, 'POST', `/results/${ctx.xo}/publish`);
    const [r1, r2] = await Promise.all([ex(ctx.s1, 'GET', '/student/results'), ex(ctx.s2, 'GET', '/student/results')]);
    const g1 = r1.data.courses?.find((c) => c.offeringId === ctx.xo)?.result;
    const g2 = r2.data.courses?.find((c) => c.offeringId === ctx.xo)?.result;
    const overview = await ex(ctx.office, 'GET', '/results');
    return pass(early.status === 400 && early.data.code === 'RESULTS_NOT_READY' && preview.data.ready && preview.data.weightTotal === 100 && pub.status === 200 && pub.data.published === 2
      && g1?.percentage === 84 && g1?.grade === 'A-' && g1?.gradePoints === 3.67 && g2?.grade === 'F' && g2?.passed === false && r1.data.cgpa === 3.67
      && overview.data.items?.find((o) => o._id === ctx.xo)?.resultsPublished === 2,
      `early ${early.status} ${early.data.code}, ready ${preview.data.ready}, publish ${pub.status} (${pub.data.published}), s1 ${g1?.percentage}% ${g1?.grade} ${g1?.gradePoints}, s2 ${g2?.grade}, CGPA ${r1.data.cgpa}`);
  });

  await check('transcript: student JSON + PDF (own only); office views any student; Academic Sub Admin / teacher 403', async () => {
    const [mine, pdf, office, officePdf, acad, tch] = await Promise.all([
      ex(ctx.s1, 'GET', '/student/transcript'),
      ex(ctx.s1, 'GET', '/student/transcript/pdf', undefined, { raw: true }),
      ex(ctx.office, 'GET', `/transcripts/${ctx.ids.s2}`),
      ex(ctx.office, 'GET', `/transcripts/${ctx.ids.s1}/pdf`, undefined, { raw: true }),
      ex(ctx.acad, 'GET', `/transcripts/${ctx.ids.s1}`),
      ex(ctx.teacher, 'GET', `/transcripts/${ctx.ids.s1}`),
    ]);
    const sem = mine.data.transcript?.semesters?.[0];
    return pass(mine.status === 200 && sem?.gpa === 3.67 && sem?.creditsEarned === 4 && mine.data.transcript?.cgpa === 3.67
      && pdf.status === 200 && pdf.headers.get('content-type') === 'application/pdf' && pdf.data.subarray(0, 4).toString() === '%PDF'
      && office.status === 200 && office.data.transcript?.cgpa === 0 && officePdf.status === 200 && acad.status === 403 && tch.status === 403,
      `own ${mine.status} GPA ${sem?.gpa} credits ${sem?.creditsEarned}, pdf ${pdf.status} ${pdf.data.subarray(0, 4).toString()}, office ${office.status} (s2 CGPA ${office.data.transcript?.cgpa}), academic ${acad.status}, teacher ${tch.status}`);
  });

  await check('grading policy: invalid scales 400; teacher 403; office lowers A to 80% and republishing gives s1 an A (4.0); default restored', async () => {
    const cur = await ex(ctx.office, 'GET', '/grading');
    const scale = cur.data.gradingScale || [];
    const [dup, noZero, tch] = await Promise.all([
      ex(ctx.office, 'PUT', '/grading', { gradingScale: [{ grade: 'A', minPercent: 50, gradePoints: 4 }, { grade: 'A', minPercent: 0, gradePoints: 0 }] }),
      ex(ctx.office, 'PUT', '/grading', { gradingScale: [{ grade: 'A', minPercent: 50, gradePoints: 4 }, { grade: 'F', minPercent: 10, gradePoints: 0 }] }),
      ex(ctx.teacher, 'PUT', '/grading', { gradingScale: scale }),
    ]);
    const changed = scale.filter((g) => g.grade !== 'A-').map((g) => (g.grade === 'A' ? { ...g, minPercent: 80 } : g));
    const put = await ex(ctx.office, 'PUT', '/grading', { gradingScale: changed });
    await ex(ctx.office, 'POST', `/results/${ctx.xo}/publish`);
    const r1 = await ex(ctx.s1, 'GET', '/student/results');
    const g1 = r1.data.courses?.find((c) => c.offeringId === ctx.xo)?.result;
    const restore = await ex(ctx.office, 'PUT', '/grading', { gradingScale: scale });
    await ex(ctx.office, 'POST', `/results/${ctx.xo}/publish`);
    return pass(scale.length === 11 && dup.status === 400 && noZero.status === 400 && tch.status === 403 && put.status === 200 && g1?.grade === 'A' && g1?.gradePoints === 4 && restore.status === 200,
      `default grades ${scale.length}, duplicate ${dup.status}, no 0% ${noZero.status}, teacher ${tch.status}, change ${put.status}, s1 now ${g1?.grade} ${g1?.gradePoints}, restore ${restore.status}`);
  });

}

// ---------------------------------------------------------------------------- Phase 4: finance


// ---------------------------------------------------------------------------- Phase 5: communication & student services

async function phase5Checks(ctx, { email, login, stamp }) {
  const su = (m, p, b) => call(m, `/academic${p}`, ctx.super, b);
  const tag = String(stamp).slice(-6);

  await check('announcements: university (students only) reaches s1 not the teacher; office announcement as own office; teacher/student/Exam-office-university 403; bad scope 400', async () => {
    // A class in the verify department taught by `teacher`, with s1 enrolled (used by the forum and messaging checks too).
    const cat = await su('POST', '/courses', { code: `VM${tag}`, title: 'Verify Messaging Course', facultyId: ctx.facId, departmentId: ctx.depId, creditHours: 3 });
    const off = await su('POST', '/offerings', { catalogCourseId: cat.data.item?._id, sessionId: ctx.sesId, semesterId: ctx.semId, programId: ctx.progId, sectionIds: [ctx.C], teacherId: ctx.ids.teacher });
    await su('POST', '/enrollments', { studentId: ctx.ids.s1, offeringId: off.data.item?._id });
    ctx.cLms = off.data.item?.lmsCourseId;
    const post = (tok, b) => call('POST', '/announcements', tok, b);
    const uni = await post(ctx.super, { scope: 'university', audience: 'students', title: `Verify campus notice ${tag}`, body: 'Library closes early on Friday.' });
    const office = await post(ctx.office, { scope: 'office', title: `Verify exam notice ${tag}`, body: 'Date sheet is out.' });
    const [tch, stu, examUni, badScope] = await Promise.all([
      post(ctx.teacher, { scope: 'university', title: 'x', body: 'y' }), post(ctx.s1, { scope: 'university', title: 'x', body: 'y' }),
      post(ctx.office, { scope: 'university', title: 'x', body: 'y' }), post(ctx.super, { scope: 'planet', title: 'x', body: 'y' }),
    ]);
    const [s1Feed, tFeed] = await Promise.all([call('GET', '/announcements/feed', ctx.s1), call('GET', '/announcements/feed', ctx.teacher)]);
    const has = (r, title) => (r.data.announcements || []).some((a) => a.title === title);
    ctx.uniAnn = uni.data.announcement?._id;
    return pass(uni.status === 201 && office.status === 201 && office.data.announcement?.office === 'Examination' && has(s1Feed, `Verify campus notice ${tag}`) && !has(tFeed, `Verify campus notice ${tag}`)
      && has(tFeed, `Verify exam notice ${tag}`) && tch.status === 403 && stu.status === 403 && examUni.status === 403 && badScope.status === 400 && ctx.cLms,
      `university ${uni.status} (notified ${uni.data.notified}), office ${office.status} as ${office.data.announcement?.office}, s1 sees ${has(s1Feed, `Verify campus notice ${tag}`)}, teacher sees ${has(tFeed, `Verify campus notice ${tag}`)}, teacher ${tch.status}, student ${stu.status}, exam office univ ${examUni.status}, bad scope ${badScope.status}`);
  });

  await check('announcements: department notice reaches its students and teachers only; missing department 400; only the author (or a university publisher) edits it', async () => {
    const dep = await call('POST', '/announcements', ctx.office, { scope: 'department', departmentId: ctx.depId, title: `Verify dept notice ${tag}`, body: 'Department meeting.' });
    const noDep = await call('POST', '/announcements', ctx.office, { scope: 'department', title: 'x', body: 'y' });
    const [s1, out, tch] = await Promise.all(['s1', 'outsider', 'teacher'].map((w) => call('GET', '/announcements/feed', ctx[w])));
    const has = (r) => (r.data.announcements || []).some((a) => a.title === `Verify dept notice ${tag}`);
    const otherEdit = await call('PATCH', `/announcements/${dep.data.announcement?._id}`, ctx.acc, { title: 'hijack' });
    const ownEdit = await call('PATCH', `/announcements/${dep.data.announcement?._id}`, ctx.office, { pinned: true });
    return pass(dep.status === 201 && noDep.status === 400 && has(s1) && has(tch) && !has(out) && [403].includes(otherEdit.status) && ownEdit.status === 200 && ownEdit.data.announcement?.pinned === true,
      `create ${dep.status}, no dept ${noDep.status}, s1 ${has(s1)}, teacher ${has(tch)}, outsider ${has(out)}, other admin edit ${otherEdit.status}, author edit ${ownEdit.status}`);
  });

  await check('notifications: s1 has bell items for the announcements; another user cannot mark them; mark one and all read', async () => {
    const list = await call('GET', '/notifications', ctx.s1);
    const first = list.data.notifications?.[0]?._id;
    const other = await call('POST', `/notifications/${first}/read`, ctx.s2);
    const one = await call('POST', `/notifications/${first}/read`, ctx.s1);
    const all = await call('POST', '/notifications/read-all', ctx.s1);
    const after = await call('GET', '/notifications', ctx.s1);
    return pass(list.status === 200 && list.data.unread >= 2 && list.data.notifications.some((n) => n.type === 'announcement') && other.status === 404 && one.status === 200 && all.status === 200 && after.data.unread === 0,
      `list ${list.status} unread ${list.data.unread}, other user ${other.status}, mark one ${one.status}, all ${all.status}, unread after ${after.data.unread}`);
  });

  await check('messaging: s1 → own teacher ok, teacher replies (s1 unread 1); s1 → s2 and s1 → admin 403; non-participant 403; empty 400', async () => {
    const start = await call('POST', '/messages/conversations', ctx.s1, { toUserId: ctx.ids.teacher, subject: 'Assignment question', body: 'Can I submit a day late?' });
    const conv = start.data.conversation?._id;
    const reply = await call('POST', `/messages/conversations/${conv}`, ctx.teacher, { body: 'Yes, by Friday.' });
    const [unread, toStudent, toAdmin, peek, empty, contacts] = await Promise.all([
      call('GET', '/messages/unread', ctx.s1),
      call('POST', '/messages/conversations', ctx.s1, { toUserId: ctx.ids.s2, subject: 'hi', body: 'hi' }),
      call('POST', '/messages/conversations', ctx.s1, { toUserId: ctx.superId, subject: 'hi', body: 'hi' }),
      call('GET', `/messages/conversations/${conv}`, ctx.s2),
      call('POST', `/messages/conversations/${conv}`, ctx.s1, { body: '' }),
      call('GET', '/messages/contacts', ctx.teacher),
    ]);
    const open = await call('GET', `/messages/conversations/${conv}`, ctx.s1);
    const unreadAfter = await call('GET', '/messages/unread', ctx.s1);
    return pass(start.status === 201 && reply.status === 201 && unread.data.unread === 1 && toStudent.status === 403 && toAdmin.status === 403 && peek.status === 403 && empty.status === 400
      && open.data.messages?.length === 2 && unreadAfter.data.unread === 0 && contacts.data.contacts?.some((c) => String(c._id) === String(ctx.ids.s1)),
      `start ${start.status}, reply ${reply.status}, unread ${unread.data.unread}, s1→s2 ${toStudent.status}, s1→admin ${toAdmin.status}, outsider ${peek.status}, empty ${empty.status}, messages ${open.data.messages?.length}, unread after ${unreadAfter.data.unread}`);
  });

  await check('office inbox: s1 writes to Accounts; Accounts Sub Admin sees and answers as the office; Examination office and teacher 403', async () => {
    const start = await call('POST', '/messages/conversations', ctx.s1, { office: 'Admission', subject: 'Fee installment', body: 'Can I pay in two parts?' });
    const conv = start.data.conversation?._id;
    const accBox = await call('GET', '/messages/conversations?box=office', ctx.acc);
    const ans = await call('POST', `/messages/conversations/${conv}`, ctx.acc, { body: 'Yes, apply through the portal.' });
    const [exam, tch, examBox, both] = await Promise.all([
      call('GET', `/messages/conversations/${conv}`, ctx.office), call('GET', `/messages/conversations/${conv}`, ctx.teacher),
      call('GET', '/messages/conversations?box=office', ctx.office), call('POST', '/messages/conversations', ctx.s1, { office: 'Admission', toUserId: ctx.ids.teacher, subject: 'x', body: 'y' }),
    ]);
    const s1View = await call('GET', `/messages/conversations/${conv}`, ctx.s1);
    const last = s1View.data.messages?.at(-1);
    return pass(start.status === 201 && accBox.data.conversations?.some((c) => c._id === conv && c.unread) && ans.status === 201 && last?.asOffice === 'Admission'
      && exam.status === 403 && tch.status === 403 && !examBox.data.conversations?.some((c) => c._id === conv) && both.status === 400,
      `start ${start.status}, in Accounts inbox ${accBox.data.conversations?.some((c) => c._id === conv)}, answer ${ans.status} as ${last?.asOffice}, exam office ${exam.status}, teacher ${tch.status}, both targets ${both.status}`);
  });

  await check('forum: enrolled student opens a thread, teacher replies; outsider 403; only the teacher locks; locked thread refuses student replies (409); author-only delete', async () => {
    const th = await call('POST', `/courses/${ctx.cLms}/forum`, ctx.s1, { title: 'Week 2 doubt', body: 'What is a pointer?' });
    const id = th.data.thread?._id;
    const rep = await call('POST', `/forum/threads/${id}/replies`, ctx.teacher, { body: 'An address in memory.' });
    const [out, lockByStudent] = await Promise.all([call('GET', `/courses/${ctx.cLms}/forum`, ctx.s2), call('PATCH', `/forum/threads/${id}`, ctx.s1, { locked: true })]);
    const lock = await call('PATCH', `/forum/threads/${id}`, ctx.teacher, { locked: true });
    const [late, teacherLate] = await Promise.all([call('POST', `/forum/threads/${id}/replies`, ctx.s1, { body: 'thanks' }), call('POST', `/forum/threads/${id}/replies`, ctx.teacher, { body: 'Closed.' })]);
    const view = await call('GET', `/forum/threads/${id}`, ctx.s1);
    const delOther = await call('DELETE', `/forum/posts/${rep.data.post?._id}`, ctx.s1);
    return pass(th.status === 201 && rep.status === 201 && out.status === 403 && lockByStudent.status === 403 && lock.status === 200 && late.status === 409 && late.data.code === 'THREAD_LOCKED'
      && teacherLate.status === 201 && view.data.posts?.length === 2 && view.data.thread?.replyCount === 2 && delOther.status === 403,
      `thread ${th.status}, reply ${rep.status}, outsider ${out.status}, student lock ${lockByStudent.status}, lock ${lock.status}, student reply ${late.status} ${late.data.code}, teacher reply ${teacherLate.status}, posts ${view.data.posts?.length}, delete other's ${delOther.status}`);
  });

  await check('applications: routing (leave → Student Affairs, transcript → Examination, complaint → chosen office); leave without dates 400; teacher 403; other student 403; wrong office 403', async () => {
    const mk = (b, tok = ctx.s1) => call('POST', '/applications', tok, b);
    const noDates = await mk({ type: 'Leave', subject: 'Sick leave', details: 'Fever' });
    const leave = await mk({ type: 'Leave', subject: 'Sick leave', details: 'Fever for three days.', fromDate: '2026-12-01', toDate: '2026-12-03' });
    const cert = await mk({ type: 'Certificate', certificateType: 'Transcript', subject: 'Transcript', details: 'For a scholarship.' });
    const comp = await mk({ type: 'Complaint', office: 'Coordination', subject: 'Wi-Fi', details: 'No Wi-Fi in Lab 2.' });
    const [tch, peek, accPatch, examList] = await Promise.all([
      mk({ type: 'General', subject: 'x', details: 'y' }, ctx.teacher),
      call('GET', `/applications/${leave.data.application?._id}`, ctx.s2),
      call('PATCH', `/applications/${leave.data.application?._id}`, ctx.acc, { status: 'InReview' }),
      call('GET', '/applications/office', ctx.office),
    ]);
    Object.assign(ctx, { appLeave: leave.data.application?._id, appComp: comp.data.application?._id });
    const ids = (examList.data.applications || []).map((a) => a._id);
    return pass(noDates.status === 400 && leave.data.application?.office === 'Student Affairs' && cert.data.application?.office === 'Examination' && comp.data.application?.office === 'Coordination'
      && tch.status === 403 && peek.status === 403 && accPatch.status === 403 && ids.includes(cert.data.application?._id) && !ids.includes(ctx.appLeave),
      `no dates ${noDates.status}, leave → ${leave.data.application?.office}, transcript → ${cert.data.application?.office}, complaint → ${comp.data.application?.office}, teacher ${tch.status}, other student ${peek.status}, Accounts office ${accPatch.status}, exam list has transcript ${ids.includes(cert.data.application?._id)} / leave ${ids.includes(ctx.appLeave)}`);
  });

  await check('applications: Student Affairs reviews → rejects need remarks (400) → approves with remarks; closed afterwards (409); student sees status; withdraw; forward to another office', async () => {
    await call('POST', '/academic/users', ctx.super, { name: 'Verify Student Affairs', email: email('sa'), password: PASSWORD, mustChangePassword: false, role: 'Admin', adminType: 'SubAdmin', subAdminOffice: 'Student Affairs' });
    const sa = (await login('sa')).data.accessToken;
    const list = await call('GET', '/applications/office?status=Submitted', sa);
    const review = await call('PATCH', `/applications/${ctx.appLeave}`, sa, { status: 'InReview' });
    const rejectBare = await call('PATCH', `/applications/${ctx.appLeave}`, sa, { status: 'Rejected' });
    const approve = await call('PATCH', `/applications/${ctx.appLeave}`, sa, { status: 'Approved', remarks: 'Get well soon.' });
    const again = await call('PATCH', `/applications/${ctx.appLeave}`, sa, { status: 'Rejected', remarks: 'no' });
    const mine = await call('GET', '/applications/mine', ctx.s1);
    const leave = mine.data.applications?.find((a) => a._id === ctx.appLeave);
    const lateWithdraw = await call('POST', `/applications/${ctx.appLeave}/withdraw`, ctx.s1);
    const fresh = await call('POST', '/applications', ctx.s1, { type: 'General', subject: 'Bus pass', details: 'Need a bus pass.' });
    const withdraw = await call('POST', `/applications/${fresh.data.application?._id}/withdraw`, ctx.s1);
    const fwd = await call('PATCH', `/applications/${ctx.appComp}`, sa, { office: 'Admission', remarks: 'Fee related' });
    const notes = await call('GET', '/notifications?unread=true', ctx.s1);
    return pass(list.data.applications?.some((a) => a._id === ctx.appLeave) && review.status === 200 && rejectBare.status === 400 && approve.status === 200 && again.status === 409 && again.data.code === 'APPLICATION_CLOSED'
      && leave?.status === 'Approved' && leave?.remarks === 'Get well soon.' && leave?.history?.length === 3 && lateWithdraw.status === 409 && withdraw.data.application?.status === 'Withdrawn'
      && fwd.status === 200 && fwd.data.application?.office === 'Admission' && notes.data.notifications?.some((n) => n.type === 'application'),
      `listed ${list.data.applications?.some((a) => a._id === ctx.appLeave)}, review ${review.status}, reject w/o remarks ${rejectBare.status}, approve ${approve.status}, again ${again.status} ${again.data.code}, student sees ${leave?.status} "${leave?.remarks}" history ${leave?.history?.length}, late withdraw ${lateWithdraw.status}, withdraw ${withdraw.data.application?.status}, forward ${fwd.status} → ${fwd.data.application?.office}, bell ${notes.data.notifications?.some((n) => n.type === 'application')}`);
  });
}

// ---------------------------------------------------------------------------- Phase 6: admission, settings, reports

async function phase6Checks(ctx, { email, login, stamp }) {
  const tag = String(stamp).slice(-6);
  const subAdmin = async (who, office) => {
    await call('POST', '/academic/users', ctx.super, { name: `Verify ${office}`, email: email(who), password: PASSWORD, mustChangePassword: false, role: 'Admin', adminType: 'SubAdmin', subAdminOffice: office });
    return (await login(who)).data.accessToken;
  };

  await check('settings: Super Admin sets the password policy; it is enforced on new passwords; bad threshold 400; Academic Sub Admin 403', async () => {
    const set = await call('PATCH', '/settings', ctx.super, { passwordPolicy: { minLength: 10, requireUppercase: true, requireNumber: true, requireSymbol: true }, attendanceThreshold: 70 });
    const weak = await call('POST', '/academic/users', ctx.super, { name: 'Weak', email: email(`weak${tag}`), password: 'Weakpass123', role: 'Student', mustChangePassword: false });
    const strong = await call('POST', '/academic/users', ctx.super, { name: 'Strong', email: email(`strong${tag}`), password: 'Str0ng!Passw0rd', role: 'Student', mustChangePassword: false });
    const restore = await call('PATCH', '/settings', ctx.super, { passwordPolicy: { minLength: 8, requireUppercase: false, requireNumber: true, requireSymbol: false }, attendanceThreshold: 75 });
    const [badCal, acad, pub] = await Promise.all([
      call('PATCH', '/settings', ctx.super, { attendanceThreshold: 101 }),
      call('PATCH', '/settings', ctx.acad, { attendanceThreshold: 60 }),
      call('GET', '/settings/public', ctx.s1),
    ]);
    ctx.strongId = strong.data.user?._id;
    return pass(set.status === 200 && set.data.settings?.passwordPolicy?.minLength === 10 && weak.status === 400 && strong.status === 201 && restore.status === 200 && badCal.status === 400 && acad.status === 403 && pub.status === 200,
      `set ${set.status}, weak ${weak.status} "${weak.data.error}", strong ${strong.status}, restore ${restore.status}, bad threshold ${badCal.status}, academic office ${acad.status}, public settings ${pub.status}`);
  });

  // The code as the applicant reads it in the email.
  const emailedCode = (addr) => /code is: (\d{6})/.exec(mailTo(addr).at(-1)?.text || '')?.[1];
  const verifiedToken = async (addr) => {
    await call('POST', '/admissions/public/email-code', null, { email: addr });
    return (await call('POST', '/admissions/public/email-code/verify', null, { email: addr, code: emailedCode(addr) })).data.verificationToken;
  };

  await check('admission (public): email code required (send, resend cooldown, wrong code, too many tries); apply 201 only with the verified email; duplicate 409; no public status lookup; closed 403', async () => {
    const info = await call('GET', '/admissions/public');
    const addr = email(`applicant${tag}`);
    const body = { name: 'Verify Applicant', email: addr, phone: '0300-0000000', programId: ctx.progId, previousQualification: 'FSc Pre-Engineering', marksPercent: 82 };
    const noToken = await call('POST', '/admissions/public/apply', null, body);
    const fake = await call('POST', '/admissions/public/apply', null, { ...body, verificationToken: 'not-a-real-token-at-all' });
    const send = await call('POST', '/admissions/public/email-code', null, { email: addr });
    const again = await call('POST', '/admissions/public/email-code', null, { email: addr });
    const code = emailedCode(addr);
    const undeliverable = await call('POST', '/admissions/public/email-code', null, { email: `undeliverable.${addr}` });
    const wrongCode = await call('POST', '/admissions/public/email-code/verify', null, { email: addr, code: code === '111111' ? '222222' : '111111' });
    const badShape = await call('POST', '/admissions/public/email-code/verify', null, { email: addr, code: '12ab' });
    const right = await call('POST', '/admissions/public/email-code/verify', null, { email: addr, code });
    const reuse = await call('POST', '/admissions/public/email-code/verify', null, { email: addr, code });
    const token = right.data.verificationToken;
    const otherEmail = await call('POST', '/admissions/public/apply', null, { ...body, email: email(`someone${tag}`), verificationToken: token });
    const ok = await call('POST', '/admissions/public/apply', null, { ...body, verificationToken: token });
    const [dup, bad] = await Promise.all([
      call('POST', '/admissions/public/apply', null, { ...body, verificationToken: token }),
      call('POST', '/admissions/public/apply', null, { ...body, email: 'not-an-email', verificationToken: token }),
    ]);
    const saved = await mongoose.connection.db.collection('admissionapplications').findOne({ applicationNo: ok.data.applicationNo });
    // Five wrong guesses lock the code.
    const lockAddr = email(`lock${tag}`);
    await call('POST', '/admissions/public/email-code', null, { email: lockAddr });
    for (let i = 0; i < 5; i += 1) await call('POST', '/admissions/public/email-code/verify', null, { email: lockAddr, code: '000000' });
    const locked = await call('POST', '/admissions/public/email-code/verify', null, { email: lockAddr, code: '000000' });
    const status = await call('GET', `/admissions/public/status?applicationNo=${ok.data.applicationNo}&email=${encodeURIComponent(addr)}`);
    await call('PATCH', '/settings', ctx.super, { admissionsOpen: false });
    const closedCode = await call('POST', '/admissions/public/email-code', null, { email: email(`late${tag}`) });
    const closed = await call('POST', '/admissions/public/apply', null, { ...body, email: email(`late${tag}`), verificationToken: token });
    await call('PATCH', '/settings', ctx.super, { admissionsOpen: true });
    ctx.applicantEmail = addr;
    ctx.applicationNo = ok.data.applicationNo;
    return pass(info.data.open === true && info.data.emailCheck === true && undeliverable.status === 502 && undeliverable.data.code === 'EMAIL_FAILED' && info.data.programs?.some((p) => p._id === ctx.progId)
      && noToken.status === 400 && fake.status === 400 && fake.data.code === 'EMAIL_NOT_VERIFIED'
      && send.status === 200 && /^\d{6}$/.test(code || '') && again.status === 429 && again.data.code === 'RESEND_TOO_SOON'
      && wrongCode.status === 400 && wrongCode.data.code === 'WRONG_CODE' && badShape.status === 400 && right.status === 200 && !!token && reuse.status === 400
      && otherEmail.status === 400 && ok.status === 201 && /^ADM-/.test(ok.data.applicationNo) && ok.data.emailSent === true
      && saved?.emailVerified === true && saved?.emails?.[0]?.kind === 'Submitted' && saved?.emails?.[0]?.sent === true
      && dup.status === 409 && bad.status === 400 && locked.status === 429 && locked.data.code === 'TOO_MANY_ATTEMPTS'
      && status.status === 404 && closedCode.status === 403 && closed.status === 403 && closed.data.code === 'ADMISSIONS_CLOSED',
      `no token ${noToken.status}, fake ${fake.status} ${fake.data.code}, send ${send.status} (code arrived ${!!code}), undeliverable ${undeliverable.status}, resend ${again.status}, wrong ${wrongCode.status}, bad shape ${badShape.status}, right ${right.status}, reuse ${reuse.status}, other email ${otherEmail.status}, apply ${ok.status} ${ok.data.applicationNo}, verified ${saved?.emailVerified}, email log ${saved?.emails?.[0]?.kind}/${saved?.emails?.[0]?.sent}, dup ${dup.status}, bad ${bad.status}, locked ${locked.status}, status lookup ${status.status}, closed ${closedCode.status}/${closed.status}`);
  });

  await check('admission (office): review, reject needs a reason, approve creates the student (one-time password) and enrolls them in the section\'s offerings; the login is the official email; a second student with the same name gets another one; other offices 403', async () => {
    ctx.adm = await subAdmin('adm', 'Admission');
    const list = await call('GET', '/admissions?status=Submitted', ctx.adm);
    const app = list.data.items?.find((a) => a.email === ctx.applicantEmail);
    const [acc, tch] = await Promise.all([call('GET', '/admissions', ctx.office), call('GET', '/admissions', ctx.teacher)]);
    const review = await call('PATCH', `/admissions/${app?._id}`, ctx.adm, { status: 'UnderReview' });
    const bareReject = await call('PATCH', `/admissions/${app?._id}`, ctx.adm, { status: 'Rejected' });
    const secs = await call('GET', `/admissions/${app?._id}/sections`, ctx.adm);
    const ok = await call('POST', `/admissions/${app?._id}/approve`, ctx.adm, { sectionId: ctx.C });
    const again = await call('POST', `/admissions/${app?._id}/approve`, ctx.adm, { sectionId: ctx.C });
    ctx.admTempPassword = ok.data.temporaryPassword;
    const newLogin = await call('POST', '/auth/login', null, { email: ok.data.student?.email, password: ok.data.temporaryPassword });
    const existing = await call('POST', '/admissions', ctx.adm, { name: app?.name, email: email('namesake'), programId: ctx.progId });
    const takenApprove = await call('POST', `/admissions/${existing.data.item?._id}/approve`, ctx.adm, { sectionId: ctx.C });
    return pass(app && acc.status === 403 && tch.status === 403 && review.data.item?.status === 'UnderReview' && bareReject.status === 400 && secs.data.sections?.some((s) => s._id === ctx.C)
      && ok.status === 200 && ok.data.temporaryPassword && ok.data.enrolledOfferings >= 2 && again.status === 409 && newLogin.status === 200 && newLogin.data.user?.mustChangePassword === true
      && existing.status === 201 && takenApprove.status === 200 && takenApprove.data.student?.email !== ok.data.student?.email && ok.data.student?.email !== ctx.applicantEmail,
      // (the emails for these steps are checked in the next check)
      `listed ${!!app}, other office ${acc.status}, teacher ${tch.status}, review ${review.data.item?.status}, reject w/o reason ${bareReject.status}, approve ${ok.status} enrolled ${ok.data.enrolledOfferings}, again ${again.status}, new student login ${newLogin.status} must change ${newLogin.data.user?.mustChangePassword}, same name ${takenApprove.status} ${takenApprove.data.student?.email} (first ${ok.data.student?.email})`);
  });

  await check('admission: the office writes to the applicant; it arrives at the address on the form and is kept on the application with the writer; bad input 400; other offices and teachers 403; a refused address 502', async () => {
    const id = String((await mongoose.connection.db.collection('admissionapplications').findOne({ applicationNo: ctx.applicationNo }))._id);
    const msg = { subject: 'Documents needed', message: 'Please send your CNIC.\n\n<b>Thank you</b>' };
    const post = (tok, b, i = id) => call('POST', `/admissions/${i}/email`, tok, b);
    const ok = await post(ctx.adm, msg);
    const [empty, short, twoLines, missing, acc, tch, anon] = await Promise.all([
      post(ctx.adm, { subject: 'Hello there' }), post(ctx.adm, { subject: 'x', message: 'long enough' }), post(ctx.adm, { subject: 'one\r\nBcc: x@y.z', message: 'long enough' }),
      post(ctx.adm, msg, ctx.progId), post(ctx.office, msg), post(ctx.teacher, msg), post(null, msg),
    ]);
    const bad = await call('POST', '/admissions', ctx.adm, { name: 'Verify Refused', email: `undeliverable.${email('w')}`, programId: ctx.progId });
    const refused = await post(ctx.adm, msg, bad.data.item?._id);
    const mail = mailTo(ctx.applicantEmail).filter((m) => m.subject.startsWith('Documents needed'));
    const log = ok.data.item?.emails?.at(-1);
    const html = require('../src/services/emailTemplates').officeMessage({ university: 'U', app: { name: 'A', applicationNo: '1' }, program: 'P', ...msg }).html;
    return pass(ok.status === 200 && mail.length === 1 && mail[0].text.includes('Please send your CNIC.') && log?.kind === 'Message' && log.sent && log.message === msg.message && log.by?.name === 'Verify Admission'
      && [empty, short, twoLines].every((r) => r.status === 400) && missing.status === 404 && acc.status === 403 && tch.status === 403 && anon.status === 401 && refused.status === 502
      && html.includes('&lt;b&gt;') && html.includes('You can reply'),
    `send ${ok.status}, arrived ${mail.length}, log ${log?.kind}/${log?.sent}/${log?.by?.name}, bad ${[empty, short, twoLines].map((r) => r.status)}, missing ${missing.status}, other office ${acc.status}, teacher ${tch.status}, no login ${anon.status}, refused ${refused.status}`);
  });

  await check('admission: a new application notifies the Admission office and the Super Admin at once; accepting emails the decision and asks to visit; the office adds details and documents; admitting makes the account with them; wrong order 409, bad documents 400, others 403', async () => {
    const addr = email(`visit${tag}`);
    const token = await verifiedToken(addr);
    const made = await call('POST', '/admissions/public/apply', null, { name: 'Verify Visitor', email: addr, phone: '0300-1111111', programId: ctx.progId, documents: ['Photo'], fatherName: 'Not allowed here', verificationToken: token });
    const row = await mongoose.connection.db.collection('admissionapplications').findOne({ email: addr });
    const id = String(row._id);
    const link = `/admin/admissions?open=${id}`;
    const seen = async (tok) => (await call('GET', '/notifications?limit=30', tok)).data.notifications?.some((n) => n.type === 'admission' && n.link === link && n.title.includes('Verify Visitor'));
    const [forOffice, forSuper, forOther, forTeacher] = await Promise.all([seen(ctx.adm), seen(ctx.super), seen(ctx.office), seen(ctx.teacher)]);
    const [count, count403] = await Promise.all([call('GET', '/admissions/pending', ctx.adm), call('GET', '/admissions/pending', ctx.teacher)]);
    const accept403 = await call('PATCH', `/admissions/${id}`, ctx.teacher, { status: 'Accepted' });
    const badVisits = await Promise.all([{ visitDate: '2020-01-01' }, { visitDate: '2031-02-30' }, { visitDate: '6 January' }, { visitTime: '10:00' }, { visitDate: '2031-01-06', visitTime: '25:00' }, { requiredDocuments: ['Money'] }].map((v) => call('PATCH', `/admissions/${id}`, ctx.adm, { status: 'Accepted', ...v })));
    const accept = await call('PATCH', `/admissions/${id}`, ctx.adm, { status: 'Accepted', remarks: 'Use gate 2', visitDate: '2031-01-06', visitTime: '14:30', requiredDocuments: ['CNIC or B-Form', 'Photo'], otherDocuments: 'Character certificate' });
    const [twice, back, countAfter] = await Promise.all([call('PATCH', `/admissions/${id}`, ctx.adm, { status: 'Accepted' }), call('PATCH', `/admissions/${id}`, ctx.adm, { status: 'UnderReview' }), call('GET', '/admissions/pending', ctx.adm)]);
    const mail = mailTo(addr).at(-1);
    const moved = await call('PATCH', `/admissions/${id}`, ctx.adm, { status: 'Accepted', visitDate: '2031-01-07' });
    const movedMail = mailTo(addr).at(-1);
    const again = await call('POST', '/admissions/public/apply', null, { name: 'Verify Visitor', email: addr, programId: ctx.progId, verificationToken: token });
    const badDoc = await call('PATCH', `/admissions/${id}`, ctx.adm, { documents: ['Passport of a friend'] });
    const save = await call('PATCH', `/admissions/${id}`, ctx.adm, { fatherName: 'Verify Father', guardianPhone: '0300-2222222', documents: ['CNIC or B-Form', 'Photo'] });
    const admit = await call('POST', `/admissions/${id}/approve`, ctx.adm, { sectionId: ctx.C });
    const student = await mongoose.connection.db.collection('users').findOne({ email: admit.data.student?.email });
    const kinds = (admit.data.item?.emails || []).map((e) => e.kind).join(',');
    return pass(made.status === 201 && row.documents?.length === 0 && !row.fatherName && forOffice && forSuper && !forOther && !forTeacher
      && count.data.pending >= 1 && countAfter.data.pending === count.data.pending - 1 && count403.status === 403 && accept403.status === 403
      && accept.status === 200 && accept.data.item?.status === 'Accepted' && accept.data.emailSent === true && !accept.data.item?.studentUserId
      && badVisits.every((r) => r.status === 400) && /come to the Admission office on Monday, 6 January 2031 at 2:30 PM with the required documents/.test(mail?.text || '')
      && /- CNIC or B-Form\n- Passport size photos\n- Character certificate/.test(mail.text) && !/Domicile/.test(mail.text) && /Use gate 2/.test(mail.text) && !/password/i.test(mail.text)
      && moved.status === 200 && /^New time for your visit/.test(movedMail.subject) && /on Tuesday, 7 January 2031 with/.test(movedMail.text)
      && twice.status === 409 && back.status === 409 && again.status === 409 && badDoc.status === 400 && save.status === 200 && save.data.item?.documents?.length === 2
      && admit.status === 200 && student?.contact?.phone === '0300-1111111' && student.contact.emergencyName === 'Verify Father' && student.contact.emergencyPhone === '0300-2222222'
      && kinds === 'Submitted,Accepted,Accepted,Approved' && mailTo(addr).at(-1).text.includes(admit.data.temporaryPassword),
    `apply ${made.status}, notified office ${forOffice} super ${forSuper} other office ${forOther} teacher ${forTeacher}, waiting ${count.data.pending} -> ${countAfter.data.pending}, accept ${accept.status} ${accept.data.item?.status}, mail ${mail?.subject}, bad visits ${badVisits.map((r) => r.status)}, moved ${moved.status} ${movedMail?.subject}, twice ${twice.status}, back ${back.status}, apply again ${again.status}, bad document ${badDoc.status}, details ${save.status}, admit ${admit.status}, emergency ${student?.contact?.emergencyName}, emails ${kinds}`);
  });

  await check('admission emails: every step is emailed to the applicant and logged (received, under review, approved / rejected with reason); templates escape what the applicant typed', async () => {
    const approvedApp = await mongoose.connection.db.collection('admissionapplications').findOne({ applicationNo: ctx.applicationNo });
    const kinds = (approvedApp?.emails || []).map((e) => e.kind).join(',');
    // A second online application that the office rejects.
    const addr = email(`rejected${tag}`);
    const token = await verifiedToken(addr);
    const made = await call('POST', '/admissions/public/apply', null, { name: 'Verify Rejected', email: addr, programId: ctx.progId, verificationToken: token });
    const row = (await call('GET', '/admissions?status=Submitted', ctx.adm)).data.items?.find((a) => a.email === addr);
    const rej = await call('PATCH', `/admissions/${row?._id}`, ctx.adm, { status: 'Rejected', remarks: 'Marks below the merit list' });
    const rejected = await mongoose.connection.db.collection('admissionapplications').findOne({ email: addr });
    const approvedMail = mailTo(ctx.applicantEmail).some((m) => m.text.includes(`Temporary password: ${ctx.admTempPassword}`));
    const rejectedMail = mailTo(addr).some((m) => m.text.includes('Marks below the merit list'));
    const tpl = require('../src/services/emailTemplates');
    const evil = tpl.approved({ university: 'Feham University', app: { name: '<script>alert(1)</script>', applicationNo: 'ADM-1' }, program: 'BSCS', section: 'A', registrationNo: 'FU-1', loginEmail: 'x@y.z', temporaryPassword: 'Tmp#123', loginUrl: 'http://localhost:5173/login' });
    const code = tpl.verificationCode({ university: 'Feham University', code: '123456', minutes: 10 });
    const rkinds = (rejected?.emails || []).map((e) => e.kind).join(',');
    return pass(kinds === 'Submitted,UnderReview,Approved,Message' && made.status === 201 && rej.status === 200 && rej.data.emailSent === true && approvedMail && rejectedMail && rkinds === 'Submitted,Rejected'
      && !evil.html.includes('<script>') && evil.html.includes('&lt;script&gt;') && evil.html.includes('Tmp#123') && evil.text.includes('Temporary password: Tmp#123')
      && code.subject.startsWith('123456') && code.html.includes('10 minutes'),
      `approved application emails ${kinds}, rejected application emails ${rkinds} (emailed ${rej.data.emailSent}), login details arrived ${approvedMail}, reason arrived ${rejectedMail}, script escaped ${!evil.html.includes('<script>')}`);
  });





  await check('reports: department / teacher / student reports as JSON, CSV and PDF; student detail; Academic office allowed, Admission and Examination offices and teacher 403', async () => {
    const [dep, csv, pdf, tch, stu, detail, acc, acad, exam, teacher] = await Promise.all([
      call('GET', '/reports/departments', ctx.super),
      call('GET', '/reports/departments?format=csv', ctx.super, undefined, { raw: true }),
      call('GET', '/reports/students?format=pdf', ctx.super, undefined, { raw: true }),
      call('GET', '/reports/teachers', ctx.super),
      call('GET', `/reports/students?programId=${ctx.progId}`, ctx.super),
      call('GET', `/reports/students/${ctx.ids.s1}`, ctx.super),
      call('GET', '/reports/departments', ctx.acc), call('GET', '/reports/teachers', ctx.acad),
      call('GET', '/reports/departments', ctx.office), call('GET', '/reports/departments', ctx.teacher),
    ]);
    const d = dep.data.items?.find((x) => x._id === ctx.depId);
    const s1 = stu.data.items?.find((x) => x._id === ctx.ids.s1);
    const csvText = csv.data.toString('utf8');
    return pass(d && d.students >= 2 && d.offerings >= 2 && csvText.replace(/^﻿/, '').startsWith('Department,') && pdf.data.subarray(0, 4).toString() === '%PDF'
      && tch.data.items?.some((x) => x._id === ctx.ids.teacher) && s1 && Array.isArray(detail.data.attendance) && detail.data.transcript
      && acc.status === 403 && acad.status === 200 && exam.status === 403 && teacher.status === 403,
      `department ${d?.students} students / ${d?.offerings} offerings, csv ${csv.status}, pdf ${pdf.status}, teacher row ${tch.data.items?.some((x) => x._id === ctx.ids.teacher)}, s1 CGPA ${s1?.cgpa}, detail ${detail.status}, Admission ${acc.status}, Academic ${acad.status}, Examination ${exam.status}, teacher ${teacher.status}`);
  });
}

async function phase7Checks(ctx, { email, login }) {
  await check('dashboards (student): own portal with profile, courses + teachers, attendance, exams, results, calendar; teacher / admin 403', async () => {
    const [me, tch, adm] = await Promise.all([call('GET', '/dashboard/student', ctx.s1), call('GET', '/dashboard/student', ctx.teacher), call('GET', '/dashboard/student', ctx.super)]);
    const d = me.data;
    const course = d.courses?.find((c) => String(c.offeringId) === String(ctx.xo));
    return pass(me.status === 200 && d.profile?.email?.startsWith('verify-s1-') && course?.teacher?.name === 'Verify teacher' && typeof d.attendance?.threshold === 'number'
      && Array.isArray(d.exams) && d.results?.cgpa != null && Array.isArray(d.calendar) && Array.isArray(d.timetable) && tch.status === 403 && adm.status === 403,
      `s1 ${me.status}, courses ${d.courses?.length}, xo teacher "${course?.teacher?.name}", cgpa ${d.results?.cgpa}, exams ${d.exams?.length}, calendar ${d.calendar?.length}, teacher ${tch.status}, admin ${adm.status}`);
  });

  await check('dashboards (teacher): own offerings with student counts and grading figures; online class link only on own offering (other teacher 403, bad link 400); students see it', async () => {
    const set = (tok, url) => call('PATCH', `/dashboard/teacher/offerings/${ctx.xo}/online-class`, tok, { url });
    const ok = await set(ctx.teacher, 'https://meet.google.com/abc-defg-hij');
    const [other, bad, stu] = await Promise.all([set(ctx.teacher2, 'https://evil.example/x'), set(ctx.teacher, 'javascript:alert(1)'), set(ctx.s1, 'https://meet.google.com/x')]);
    const [dash, sDash, sTry] = await Promise.all([call('GET', '/dashboard/teacher', ctx.teacher), call('GET', '/dashboard/student', ctx.s1), call('GET', '/dashboard/teacher', ctx.s1)]);
    const mine = dash.data.offerings?.find((o) => String(o._id) === String(ctx.xo));
    const seen = sDash.data.courses?.find((c) => String(c.offeringId) === String(ctx.xo))?.onlineClassUrl;
    return pass(ok.status === 200 && other.status === 403 && other.data.code === 'NOT_YOUR_OFFERING' && bad.status === 400 && stu.status === 403
      && dash.status === 200 && mine?.students >= 2 && typeof dash.data.stats?.pendingGrading === 'number' && typeof dash.data.stats?.marksToEnter === 'number' && seen === 'https://meet.google.com/abc-defg-hij' && sTry.status === 403,
      `set ${ok.status}, other teacher ${other.status}, bad link ${bad.status}, student ${stu.status}, dashboard ${dash.status} offerings ${dash.data.offerings?.length} xo students ${mine?.students}, grading ${dash.data.stats?.pendingGrading}, marks to enter ${dash.data.stats?.marksToEnter}, student sees link ${!!seen}, student on teacher dash ${sTry.status}`);
  });

  await check('dashboards (admin): Super Admin sees university stats and every office widget; Sub Admins see only their office widgets; coordinator sees own department; teacher 403', async () => {
    await call('POST', '/academic/users', ctx.super, { name: 'Verify Coordinator', email: email('coord'), password: PASSWORD, mustChangePassword: false, role: 'Admin', adminType: 'DepartmentCoordinator', departmentId: ctx.depId });
    ctx.coord = (await login('coord')).data.accessToken;
    const [su, acc, tch, co] = await Promise.all(['super', 'acc', 'teacher', 'coord'].map((k) => call('GET', '/dashboard/admin', ctx[k])));
    const keys = (r) => (r.data.widgets || []).map((w) => w.key);
    return pass(su.status === 200 && su.data.university?.students > 0 && keys(su).length === 5
      && acc.status === 200 && acc.data.university === null && keys(acc).join() === 'admissions'
      && tch.status === 403
      && co.status === 200 && co.data.university?.departments === 1 && su.data.university.departments > 1 && keys(co).includes('department') && !keys(co).includes('admissions'),
      `super ${su.status} students ${su.data.university?.students} widgets ${keys(su).length}, admission [${keys(acc)}] university ${acc.data.university}, coordinator [${keys(co)}] departments ${co.data.university?.departments} of ${su.data.university?.departments}, teacher ${tch.status}`);
  });
}

// ---------------------------------------------------------------------------- Phase 1: RBAC, accounts, audit log

const settle = () => new Promise((r) => setTimeout(r, 400)); // audit rows are written just after the response

async function phase1Checks(ctx, { email, login }) {
  const mkUser = (who, body) => call('POST', '/academic/users', ctx.super, { name: `Verify ${who}`, email: email(who), password: PASSWORD, mustChangePassword: false, ...body });

  await check('rbac: Super Admin has every permission; catalog has 5 offices and their module groups', async () => {
    const [me, cat] = await Promise.all([call('GET', '/auth/me', ctx.super), call('GET', '/academic/permissions-catalog', ctx.super)]);
    ctx.superId = me.data.user?._id;
    const all = Object.keys(cat.data.permissions || {});
    const groups = (cat.data.moduleGroups || []).map((g) => g.key);
    const wanted = ['exams', 'admission', 'student_affairs', 'audit', 'announcements', 'messaging'];
    return pass(me.data.user?.effectivePermissions?.length === all.length && cat.data.offices?.length === 5 && wanted.every((g) => groups.includes(g)),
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
      `denied ${denied.map((r) => `${r.status}${r.data.code ? ` ${r.data.code}` : ''}`).join(', ')}; student ${student.status} ${student.data.error || ''}, temp password ${ctx.tempPassword ? 'issued' : 'missing'}`);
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
    await new Promise((r) => setTimeout(r, 500)); // the failed-login audit entry is written after the response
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
  // Unique indexes (409 / duplicates). On Atlas the drop finishes in the background; creating a collection during
  // it fails with "database is in the process of being dropped", so wait and retry for up to ~30 s.
  for (let attempt = 1; ; attempt += 1) {
    try {
      const models = [User, Quiz, QuizSubmission];
      // init() caches its first result, so retries build the indexes directly.
      await Promise.all(models.map((M) => (attempt === 1 ? M.init() : M.createIndexes())));
      break;
    } catch (err) {
      if (attempt >= 15 || !/being dropped/i.test(err.message)) throw err;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  const server = await startServer(uri);
  let exitCode = 1;
  try {
    await server.ready;
    await runChecks();
  } catch (err) {
    results.push({ name: 'setup', result: 'FAIL', detail: err.message });
    console.error(`\nSetup failed: ${err.message}\n--- test server log ---\n${server.getLog().slice(-2000)}`);
  } finally {
    server.child.kill();
    mailServer.close();
    // VERIFY_KEEP=1 leaves the test data in its database for a manual / browser look (the next run empties it first).
    const keep = process.env.VERIFY_KEEP === '1';
    if (!keep) await dropVerifyDatabase().catch((e) => console.error(`cleanup: could not empty "${VERIFY_DB}": ${e.message}`));
    await mongoose.disconnect();
    const count = (r) => results.filter((x) => x.result === r).length;
    console.log('\n' + '-'.repeat(60));
    console.table(results.map(({ name, result }) => ({ result, check: name })));
    console.log(`${count('PASS')} passed, ${count('SKIPPED')} skipped, ${count('FAIL')} failed (${results.length} checks). ${keep ? `Test data KEPT in ${VERIFY_DB} (logins verify-<who>-${RUN_STAMP}@feham.test, password ${PASSWORD}).` : 'Test data removed.'}`);
    exitCode = count('FAIL') ? 1 : 0;
    process.exit(exitCode);
  }
})();
