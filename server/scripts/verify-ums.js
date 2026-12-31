#!/usr/bin/env node
/**
 * Feham end-to-end API verification (`npm run verify` in server/): terms, roll numbers, exam schedules, improvements.
 * (The wider suite is scripts/verify-legacy.js: `npm run verify:legacy`, about 8 minutes.)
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
const { spawn } = require('child_process');

const SERVER_DIR = path.join(__dirname, '..');
require('dotenv').config({ path: path.join(SERVER_DIR, '.env'), quiet: true });
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { resolveMongoUri } = require('../src/config/db');

const User = require('../src/models/User');
const AcademicSession = require('../src/models/AcademicSession');
const AdmissionBatch = require('../src/models/AdmissionBatch');
const RollNumberLedger = require('../src/models/RollNumberLedger');
const ExamSchedule = require('../src/models/ExamSchedule');
const ImprovementRequest = require('../src/models/ImprovementRequest');
const CourseResult = require('../src/models/CourseResult');

const VERIFY_DB = process.env.VERIFY_DB_NAME || 'feham_verify';
const PORT = process.env.VERIFY_PORT || '5055';
const API = `http://localhost:${PORT}/api`;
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
const refreshCookie = (res) => (res.headers.getSetCookie?.() || []).find((c) => c.startsWith('refreshToken='))?.split(';')[0];

function startServer(uri) {
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: SERVER_DIR,
    // dotenv never overrides variables that are already set, so these win over server/.env:
    env: { ...process.env, MONGODB_URI: uri, PORT, NODE_ENV: 'development', MEDIA_STORAGE: 'local', STRIPE_SECRET_KEY: '', SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '', EMAIL_ENABLED: 'false', EMAIL_CODE_RATE_LIMIT_MAX: '1000', ALLOW_SELF_REGISTRATION: 'false', AUTH_RATE_LIMIT_MAX: '1000', FEE_REMINDERS: 'off' },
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
  const tag = String(stamp).slice(-5);
  const email = (who) => `verify-${who}-${stamp}@feham.test`;
  const ctx = {};
  const su = (m, p, b) => call(m, `/academic${p}`, ctx.super, b);
  const oid = (v) => new mongoose.Types.ObjectId(String(v));
  const DAY = 86400000;
  const ymd = (d) => new Date(d).toISOString().slice(0, 10);
  const mkStudent = (who, body) => su('POST', '/users', { firstName: 'Verify', lastName: who, password: PASSWORD, role: 'Student', mustChangePassword: false, ...body });

  // ----- setup: Super Admin, a faculty, department, two programs, a course in the curriculum
  await check('setup: Super Admin logs in; faculty, department, programs BSCS and BSSE, a catalog course in semester 1 are created', async () => {
    await User.create({ name: 'Verify Super Admin', email: email('super'), passwordHash: await bcrypt.hash(PASSWORD, 12), role: 'Admin', adminType: 'SuperAdmin' });
    const l = await call('POST', '/auth/login', null, { email: email('super'), password: PASSWORD });
    ctx.super = l.data.accessToken;
    const fac = await su('POST', '/faculties', { name: `Verify Computing ${tag}`, code: `VF${tag}` });
    ctx.facId = fac.data.item?._id;
    const dep = await su('POST', '/departments', { name: `Verify CS ${tag}`, code: `VD${tag}`, facultyId: ctx.facId });
    ctx.depId = dep.data.item?._id;
    const p1 = await su('POST', '/programs', { name: 'Verify BS Computer Science', code: 'BSCS', departmentId: ctx.depId, degreeLevel: 'BS', durationYears: 4, totalSemesters: 8 });
    const p2 = await su('POST', '/programs', { name: 'Verify BS Software Engineering', code: 'BSSE', departmentId: ctx.depId, degreeLevel: 'BS', durationYears: 4, totalSemesters: 8 });
    ctx.cs = p1.data.item?._id; ctx.se = p2.data.item?._id;
    const course = await su('POST', '/courses', { code: `VC${tag}1`, title: 'Verify Programming', facultyId: ctx.facId, departmentId: ctx.depId });
    const cur = await Promise.all([ctx.cs, ctx.se].map((programId) => su('POST', '/curriculum', { programId, catalogCourseId: course.data.item?._id, semesterNumber: 1 })));
    return pass(l.status === 200 && fac.status === 201 && dep.status === 201 && p1.status === 201 && p2.status === 201 && course.status === 201 && cur.every((r) => r.status === 201),
      `login ${l.status}, faculty ${fac.status}, dept ${dep.status}, programs ${p1.status}/${p2.status}, course ${course.status}, curriculum ${cur.map((r) => r.status)}`);
  });

  // ----- terms
  await check('terms: Fall 2027 = F27 (Sep–Jan), Spring 2028 = S28 (Feb–Jun), academic year 2027–2028; a repeat is 409; a bad season is 400', async () => {
    const f = await su('POST', '/sessions', { season: 'Fall', year: 2027, status: 'Active' });
    const s = await su('POST', '/sessions', { season: 'Spring', year: 2028 });
    const dup = await su('POST', '/sessions', { season: 'Fall', year: 2027 });
    const bad = await su('POST', '/sessions', { season: 'Summer', year: 2027 });
    ctx.f27 = f.data.item; ctx.s28 = s.data.item;
    return pass(f.status === 201 && f.data.item.sessionId === 'F27' && f.data.item.name === 'Fall 2027' && ymd(f.data.item.startDate) === '2027-09-01' && ymd(f.data.item.endDate) === '2028-01-31'
      && f.data.item.term?.semesterId === 'F27' && s.status === 201 && s.data.item.sessionId === 'S28' && s.data.item.name === 'Spring 2028' && ymd(s.data.item.startDate) === '2028-02-01' && ymd(s.data.item.endDate) === '2028-06-30'
      && dup.status === 409 && bad.status === 400,
    `${f.data.item?.sessionId} "${f.data.item?.name}" ${ymd(f.data.item?.startDate)}→${ymd(f.data.item?.endDate)}, ${s.data.item?.sessionId} "${s.data.item?.name}", repeat ${dup.status}, Summer ${bad.status}`);
  });
  await check('terms: generating terms creates the next ones as Upcoming (never active), skips existing ones, and history is untouched', async () => {
    const g = await su('POST', '/sessions/generate', { count: 2 });
    const again = await su('POST', '/sessions/generate', { count: 1 });
    ctx.gen = g.data.items || [];
    const f27 = await mongoose.connection.db.collection('academicsessions').findOne({ sessionId: 'F27' });
    return pass(g.status === 201 && ctx.gen.map((x) => x.sessionId).join() === 'F28,S29' && ctx.gen.every((x) => x.status === 'Upcoming' && x.generated === true)
      && again.status === 201 && again.data.items?.[0]?.sessionId === 'F29' && f27.status === 'Active',
    `generated ${ctx.gen.map((x) => `${x.sessionId}/${x.status}`)}, next ${again.data.items?.map((x) => x.sessionId)}, F27 still ${f27.status}`);
  });
  await check('terms: activate / postpone / deactivate / cancel follow the rules', async () => {
    const id = ctx.gen[0]._id;
    const act = await su('POST', `/sessions/${id}/status`, { action: 'activate' });
    const lateP = await su('POST', `/sessions/${id}/status`, { action: 'postpone', days: 7 });
    const deact = await su('POST', `/sessions/${id}/status`, { action: 'deactivate' });
    const before = ymd(ctx.gen[0].startDate);
    const post = await su('POST', `/sessions/${id}/status`, { action: 'postpone', days: 10 });
    const shifted = ymd(post.data.item?.startDate) === ymd(new Date(new Date(before).getTime() + 10 * DAY));
    const canc = await su('POST', `/sessions/${id}/status`, { action: 'cancel' });
    const react = await su('POST', `/sessions/${id}/status`, { action: 'activate' });
    const badAct = await su('POST', `/sessions/${id}/status`, { action: 'explode' });
    return pass(act.data.item?.status === 'Active' && lateP.status === 409 && deact.data.item?.status === 'Upcoming' && post.status === 200 && shifted && canc.data.item?.status === 'Cancelled' && react.status === 409 && badAct.status === 400,
      `activate ${act.data.item?.status}, postpone active ${lateP.status}, deactivate ${deact.data.item?.status}, postpone ${post.status} shifted ${shifted}, cancel ${canc.data.item?.status}, re-activate ${react.status}, bad action ${badAct.status}`);
  });
  await check('terms: term calendar and improvement policy are saved and validated in System Settings', async () => {
    const ok = await call('PATCH', '/settings', ctx.super, { termCalendar: { fall: { startMonth: 9, startDay: 1, endMonth: 1, endDay: 31 }, spring: { startMonth: 2, startDay: 1, endMonth: 6, endDay: 30 }, autoGenerate: false, generateAhead: 2 }, improvementPolicy: { enabled: true, maxAttempts: 2, resultPolicy: 'best', maxEligibleGradePoints: 3.5 } });
    const bad = await call('PATCH', '/settings', ctx.super, { termCalendar: 'nope' });
    const back = await call('PATCH', '/settings', ctx.super, { improvementPolicy: { enabled: true, maxAttempts: 1, resultPolicy: 'best', maxEligibleGradePoints: 3.5 } });
    return pass(ok.status === 200 && ok.data.settings?.improvementPolicy?.maxAttempts === 2 && bad.status === 400 && back.data.settings?.improvementPolicy?.maxAttempts === 1, `save ${ok.status}, bad ${bad.status}, restore ${back.status}`);
  });

  // ----- official emails and roll numbers
  await check('roll numbers: 8 students created at the same moment get BSCS-F27-1…8 (distinct, no gaps); registration number mirrors the roll; official student email; a program is required', async () => {
    const made = await Promise.all(Array.from({ length: 8 }, (_, i) => mkStudent(`Roll${i}`, { programId: ctx.cs, admissionSessionId: ctx.f27._id })));
    ctx.students = made.map((r) => r.data.user).filter(Boolean);
    const rolls = ctx.students.map((u) => u.rollNumber).sort((a, b) => Number(a.split('-')[2]) - Number(b.split('-')[2]));
    const expect = Array.from({ length: 8 }, (_, i) => `BSCS-F27-${i + 1}`);
    const noProgram = await mkStudent('NoProgram', {});
    const docs = await User.find({ _id: { $in: ctx.students.map((u) => oid(u._id)) } }).lean();
    return pass(made.every((r) => r.status === 201) && rolls.join() === expect.join() && docs.every((d) => d.registrationNo === d.rollNumber && String(d.admissionSessionId) === String(ctx.f27._id) && d.batchId)
      && ctx.students.every((u) => /@student\./.test(u.email)) && noProgram.status === 400,
    `status ${made.map((r) => r.status).join('')}, rolls ${rolls.join(' ')}, email ${ctx.students[0]?.email}, no program ${noProgram.status}`);
  });
  await check('roll numbers: each program and each admission term count on their own (BSSE-F27-1, BSCS-S28-1); logging in with the roll number works', async () => {
    const se = await mkStudent('Se1', { programId: ctx.se, admissionSessionId: ctx.f27._id });
    const sp = await mkStudent('Sp1', { programId: ctx.cs, admissionSessionId: ctx.s28._id });
    ctx.se1 = se.data.user; ctx.sp1 = sp.data.user;
    const byRoll = await call('POST', '/auth/login', null, { email: sp.data.user?.rollNumber, password: PASSWORD });
    return pass(se.data.user?.rollNumber === 'BSSE-F27-1' && sp.data.user?.rollNumber === 'BSCS-S28-1' && byRoll.status === 200 && byRoll.data.accessToken,
      `${se.data.user?.rollNumber}, ${sp.data.user?.rollNumber}, login by roll ${byRoll.status}`);
  });
  await check('roll numbers: a deleted student\'s number is never reused; the next one is BSCS-F27-9', async () => {
    const victim = ctx.students.find((u) => u.rollNumber === 'BSCS-F27-8');
    await User.deleteOne({ _id: oid(victim._id) });
    const next = await mkStudent('After', { programId: ctx.cs, admissionSessionId: ctx.f27._id });
    const taken = await RollNumberLedger.countDocuments({ roll: 'BSCS-F27-8' });
    ctx.students = ctx.students.filter((u) => u.rollNumber !== 'BSCS-F27-8');
    return pass(next.data.user?.rollNumber === 'BSCS-F27-9' && taken === 1, `next ${next.data.user?.rollNumber}, ledger still holds BSCS-F27-8: ${taken === 1}`);
  });
  await check('roll numbers: moving a student to another semester keeps the roll number and the batch', async () => {
    const u = ctx.students[0];
    const before = await User.findById(u._id).lean();
    const mv = await su('PATCH', `/users/${u._id}`, { currentSemester: 2 });
    const after = await User.findById(u._id).lean();
    // put the student back so the rollover check below starts from a known state
    await User.updateOne({ _id: oid(u._id) }, { $set: { currentSemester: 1 } });
    return pass(mv.status === 200 && after.rollNumber === before.rollNumber && String(after.batchId) === String(before.batchId), `${mv.status}, roll ${before.rollNumber} → ${after.rollNumber}, semester ${before.currentSemester} → ${after.currentSemester}`);
  });
  await check('roll numbers: correction is Super Admin only, needs a valid new number and a reason, is logged, and old numbers cannot be taken again', async () => {
    const target = ctx.students[1];
    const tc = await su('POST', '/users', { firstName: 'Verify', lastName: 'Teacher', password: PASSWORD, role: 'Teacher', mustChangePassword: false });
    const tl = await call('POST', '/auth/login', null, { email: tc.data.user?.email, password: PASSWORD });
    ctx.teacher = tl.data.accessToken; ctx.teacherUser = tc.data.user;
    const asTeacher = await call('POST', `/academic/students/${target._id}/roll-number`, ctx.teacher, { rollNumber: 'BSCS-F27-50', reason: 'trying' });
    const badFormat = await su('POST', `/students/${target._id}/roll-number`, { rollNumber: 'nope', reason: 'typo fix' });
    const noReason = await su('POST', `/students/${target._id}/roll-number`, { rollNumber: 'BSCS-F27-50' });
    const ok = await su('POST', `/students/${target._id}/roll-number`, { rollNumber: 'BSCS-F27-50', reason: 'Data entry mistake' });
    const reuse = await su('POST', `/students/${target._id}/roll-number`, { rollNumber: target.rollNumber, reason: 'going back' });
    const taken = await su('POST', `/students/${ctx.students[2]._id}/roll-number`, { rollNumber: ctx.students[0].rollNumber, reason: 'steal' });
    const ev = await mongoose.connection.db.collection('studentrecordevents').countDocuments({ studentId: oid(target._id), type: 'RollNumberChanged' });
    const audit = await mongoose.connection.db.collection('auditlogs').countDocuments({ path: /roll-number/ });
    const row = await RollNumberLedger.findOne({ roll: target.rollNumber }).lean();
    ctx.students[1].rollNumber = 'BSCS-F27-50';
    return pass(tl.status === 200 && asTeacher.status === 403 && badFormat.status === 400 && noReason.status === 400 && ok.status === 200 && ok.data.to === 'BSCS-F27-50' && reuse.status === 409 && taken.status === 409
      && ev === 1 && audit >= 1 && row?.replacedBy === 'BSCS-F27-50',
    `teacher ${asTeacher.status}, bad format ${badFormat.status}, no reason ${noReason.status}, ok ${ok.status}, old number ${reuse.status}, someone else's ${taken.status}, record events ${ev}, audit rows ${audit}`);
  });
  await check('batches: the list shows each program + term with student count and roll range; only staff with the batches permission can read it', async () => {
    const list = await su('GET', '/batches');
    const cs27 = (list.data.items || []).find((b) => b.batchCode === 'BSCS-F27');
    const members = await su('GET', `/batches/${cs27?._id}/students`);
    const asTeacher = await call('GET', '/academic/batches', ctx.teacher);
    return pass(list.status === 200 && cs27?.studentCount === 8 && cs27.rolls.first === 'BSCS-F27-1' && cs27.rolls.last === 'BSCS-F27-9' && (list.data.items || []).some((b) => b.batchCode === 'BSSE-F27') && members.data.items?.length === 8 && asTeacher.status === 403,
      `BSCS-F27 students ${cs27?.studentCount}, range ${cs27?.rolls?.first}…${cs27?.rolls?.last}, members ${members.data.items?.length}, teacher ${asTeacher.status}`);
  });
  await check('official email: teachers get middle.first@feham.edu, a second identical name gets a number', async () => {
    const a = await su('POST', '/users', { firstName: 'Ali', middleName: 'Raza', lastName: 'Khan', password: PASSWORD, role: 'Teacher', mustChangePassword: false });
    const b = await su('POST', '/users', { firstName: 'Ali', middleName: 'Raza', lastName: 'Khan', password: PASSWORD, role: 'Teacher', mustChangePassword: false });
    return pass(a.data.user?.email === 'raza.ali@feham.edu' && b.data.user?.email === 'raza.ali2@feham.edu', `${a.data.user?.email}, ${b.data.user?.email}`);
  });

  // ----- exam schedules
  await check('exam schedules: a new schedule is a draft nobody else sees; an overlapping one for the same term, type and audience is 409; bad dates 400', async () => {
    const stuLogin = await call('POST', '/auth/login', null, { email: ctx.students[0].email, password: PASSWORD });
    ctx.stu = stuLogin.data.accessToken;
    const body = { sessionId: ctx.f27._id, type: 'Midterm', title: 'Midterm Fall 2027', startDate: '2027-11-01', endDate: '2027-11-10', scope: { level: 'university' }, instructions: 'Bring your ID card' };
    const c = await call('POST', '/exam-schedules', ctx.super, body);
    ctx.mid = c.data.item;
    const dup = await call('POST', '/exam-schedules', ctx.super, { ...body, title: 'again', startDate: '2027-11-05', endDate: '2027-11-06' });
    const bad = await call('POST', '/exam-schedules', ctx.super, { ...body, title: 'bad', type: 'Final', startDate: '2027-12-05', endDate: '2027-12-01' });
    const noFaculty = await call('POST', '/exam-schedules', ctx.super, { ...body, title: 'nofac', type: 'Final', scope: { level: 'faculty' } });
    const studentList = await call('GET', '/exam-schedules', ctx.stu);
    const studentCreate = await call('POST', '/exam-schedules', ctx.stu, body);
    return pass(c.status === 201 && c.data.item.status === 'Draft' && dup.status === 409 && bad.status === 400 && noFaculty.status === 400 && studentList.status === 200 && studentList.data.items.length === 0 && studentCreate.status === 403,
      `create ${c.status} ${c.data.item?.status}, overlap ${dup.status}, bad dates ${bad.status}, faculty without id ${noFaculty.status}, student sees ${studentList.data.items?.length}, student creates ${studentCreate.status}`);
  });
  await check('exam schedules: published, the student and the teacher see it; the Semester exam week is kept in step; the calendar shows it once (no duplicate Semester event)', async () => {
    const pub = await call('POST', `/exam-schedules/${ctx.mid._id}/publish`, ctx.super);
    const [sl, tl] = await Promise.all([call('GET', '/exam-schedules', ctx.stu), call('GET', '/exam-schedules', ctx.teacher)]);
    const sem = await mongoose.connection.db.collection('semesters').findOne({ semesterId: 'F27' });
    const cal = await call('GET', '/calendar/events?from=2027-10-01&to=2027-12-31', ctx.stu);
    const exam = (cal.data.items || []).filter((i) => /Midterm/i.test(i.title) || /Midterm/.test(i.type));
    return pass(pub.status === 200 && sl.data.items.length === 1 && sl.data.items[0].phase && tl.data.items.length === 1 && ymd(sem.midtermExamStart) === '2027-11-01' && exam.length === 1 && exam[0].source === 'exam',
      `publish ${pub.status}, student ${sl.data.items.length}, teacher ${tl.data.items.length}, semester mirror ${ymd(sem.midtermExamStart)}, calendar midterm items ${exam.length} (${exam.map((e) => e.source)})`);
  });
  await check('exam schedules: Regular and Weekend classes can have different dates; faculty and other-program schedules reach only the right students', async () => {
    const mk = (b) => call('POST', '/exam-schedules', ctx.super, { sessionId: ctx.f27._id, type: 'Final', startDate: '2028-01-05', endDate: '2028-01-12', ...b });
    const wk = await mk({ title: 'Final BSCS Weekend', shift: 'Weekend', scope: { level: 'program', programId: ctx.cs } });
    const rg = await mk({ title: 'Final BSCS Regular', shift: 'Regular', startDate: '2028-01-02', endDate: '2028-01-09', scope: { level: 'program', programId: ctx.cs } });
    const fac = await mk({ title: 'Faculty notice', type: 'Makeup', startDate: '2028-01-20', endDate: '2028-01-22', scope: { level: 'faculty', facultyId: ctx.facId } });
    const other = await mk({ title: 'BSSE only', type: 'Makeup', startDate: '2028-01-25', endDate: '2028-01-26', scope: { level: 'program', programId: ctx.se } });
    await Promise.all([wk, rg, fac, other].map((r) => call('POST', `/exam-schedules/${r.data.item?._id}/publish`, ctx.super)));
    const u = await User.findById(ctx.students[0]._id).lean();
    const titles = async () => (await call('GET', '/exam-schedules', ctx.stu)).data.items.map((s) => s.title).sort().join(' | ');
    const sections = mongoose.connection.db.collection('classsections');
    const regular = await titles();
    await sections.updateOne({ _id: u.sectionId }, { $set: { shift: 'Weekend' } });
    const weekend = await titles();
    await sections.updateOne({ _id: u.sectionId }, { $set: { shift: 'Regular' } });
    const all = (await call('GET', '/exam-schedules', ctx.super)).data.items.length;
    return pass([wk, rg, fac, other].every((r) => r.status === 201) && regular === 'Faculty notice | Final BSCS Regular | Midterm Fall 2027' && weekend === 'Faculty notice | Final BSCS Weekend | Midterm Fall 2027' && all === 5,
      `regular student: ${regular}; weekend student: ${weekend}; Super Admin sees ${all}`);
  });
  await check('exam schedules: a published schedule is kept (delete 409), can be cancelled, then students no longer see it; a cancelled one cannot be changed', async () => {
    const list = (await call('GET', '/exam-schedules', ctx.super)).data.items;
    const fac = list.find((s) => s.title === 'Faculty notice');
    const del = await call('DELETE', `/exam-schedules/${fac._id}`, ctx.super);
    const canc = await call('POST', `/exam-schedules/${fac._id}/cancel`, ctx.super, { reason: 'moved' });
    const edit = await call('PATCH', `/exam-schedules/${fac._id}`, ctx.super, { title: 'renamed' });
    const stuSees = (await call('GET', '/exam-schedules', ctx.stu)).data.items.some((s) => s.title === 'Faculty notice');
    const draft = await call('POST', '/exam-schedules', ctx.super, { sessionId: ctx.f27._id, type: 'Final', title: 'Draft only', startDate: '2028-02-01', endDate: '2028-02-02', scope: { level: 'university' } });
    const delDraft = await call('DELETE', `/exam-schedules/${draft.data.item?._id}`, ctx.super);
    return pass(del.status === 409 && canc.status === 200 && edit.status === 409 && !stuSees && delDraft.status === 200, `delete published ${del.status}, cancel ${canc.status}, edit cancelled ${edit.status}, student still sees ${stuSees}, delete draft ${delDraft.status}`);
  });

  // ----- improvement subjects
  await check('improvement: a passed subject graded below the limit becomes eligible once an Improvement exam is scheduled; failed subjects never are', async () => {
    const s = ctx.students[0];
    const base = { studentId: oid(s._id), semesterId: oid(ctx.f27.term._id), catalogCourseId: oid(ctx.f27._id), creditHours: 3 };
    const good = await CourseResult.create({ ...base, offeringId: new mongoose.Types.ObjectId(), courseCode: 'VER101', courseTitle: 'Verify Subject', percentage: 62, grade: 'C', gradePoints: 2.0, passed: true });
    const fail = await CourseResult.create({ ...base, catalogCourseId: new mongoose.Types.ObjectId(), offeringId: new mongoose.Types.ObjectId(), courseCode: 'VER102', courseTitle: 'Verify Failed', percentage: 30, grade: 'F', gradePoints: 0, passed: false });
    ctx.res = good; ctx.failRes = fail;
    const before = await call('GET', '/improvements/eligible', ctx.stu);
    const sch = await call('POST', '/exam-schedules', ctx.super, { sessionId: ctx.s28._id, type: 'Improvement', title: 'Improvement exams Spring 2028', startDate: '2099-01-10', endDate: '2099-01-15', scope: { level: 'university' } });
    await call('POST', `/exam-schedules/${sch.data.item?._id}/publish`, ctx.super);
    const after = await call('GET', '/improvements/eligible', ctx.stu);
    const find = (r, code) => r.data.items?.find((i) => i.code === code);
    const failTry = await call('POST', '/improvements', ctx.stu, { resultId: String(fail._id) });
    return pass(before.status === 200 && find(before, 'VER101')?.eligible === false && find(after, 'VER101')?.eligible === true && find(after, 'VER102')?.eligible === false && failTry.status === 409,
      `before: ${find(before, 'VER101')?.reason}; after eligible ${find(after, 'VER101')?.eligible}; failed subject ${find(after, 'VER102')?.reason}, request ${failTry.status}`);
  });
  await check('improvement: request, duplicate refused, result refused before approval, approve, result recorded; the original result is untouched', async () => {
    const sub = await call('POST', '/improvements', ctx.stu, { resultId: String(ctx.res._id) });
    const dup = await call('POST', '/improvements', ctx.stu, { resultId: String(ctx.res._id) });
    const id = sub.data.item?._id;
    const early = await call('POST', `/improvements/${id}/result`, ctx.super, { marks: 80, totalMarks: 100 });
    const noReason = await call('POST', `/improvements/${id}/reject`, ctx.super, {});
    const studentApprove = await call('POST', `/improvements/${id}/approve`, ctx.stu);
    const ok = await call('POST', `/improvements/${id}/approve`, ctx.super);
    const badMarks = await call('POST', `/improvements/${id}/result`, ctx.super, { marks: 120, totalMarks: 100 });
    const rec = await call('POST', `/improvements/${id}/result`, ctx.super, { marks: 82, totalMarks: 100 });
    const again = await call('POST', '/improvements', ctx.stu, { resultId: String(ctx.res._id) });
    const orig = await CourseResult.findById(ctx.res._id).lean();
    ctx.req = rec.data.item;
    return pass(sub.status === 201 && dup.status === 409 && early.status === 409 && noReason.status === 400 && studentApprove.status === 403 && ok.data.item?.status === 'Approved' && badMarks.status === 400
      && rec.status === 200 && rec.data.item.status === 'Completed' && rec.data.item.result.grade === 'A-' && rec.data.item.finalStatus === 'Improved' && again.status === 409 && orig.grade === 'C' && orig.percentage === 62,
    `submit ${sub.status}, duplicate ${dup.status}, early result ${early.status}, reject w/o reason ${noReason.status}, student approves ${studentApprove.status}, bad marks ${badMarks.status}, result ${rec.data.item?.result?.grade} ${rec.data.item?.finalStatus}, second attempt ${again.status}, original ${orig.grade}`);
  });
  await check('improvement: the transcript lists every attempt and counts the best (or the latest, by policy)', async () => {
    const tr = await call('GET', '/exams/student/transcript', ctx.stu);
    const course = (r) => (r.data.transcript?.semesters || []).flatMap((s) => s.courses).find((c) => c.code === 'VER101');
    const row = course(tr);
    await ImprovementRequest.updateOne({ _id: oid(ctx.req._id) }, { $set: { 'result.grade': 'D', 'result.gradePoints': 1.0, 'result.percentage': 52 } });
    const best = course(await call('GET', '/exams/student/transcript', ctx.stu));
    await call('PATCH', '/settings', ctx.super, { improvementPolicy: { enabled: true, maxAttempts: 1, resultPolicy: 'latest', maxEligibleGradePoints: 3.5 } });
    const latest = course(await call('GET', '/exams/student/transcript', ctx.stu));
    await call('PATCH', '/settings', ctx.super, { improvementPolicy: { enabled: true, maxAttempts: 1, resultPolicy: 'best', maxEligibleGradePoints: 3.5 } });
    return pass(row?.grade === 'A-' && row.attempts?.length === 2 && row.attempts[0].grade === 'C' && best.grade === 'C' && best.countedAttempt === 0 && latest.grade === 'D' && latest.countedAttempt === 1 && best.attempts.length === 2,
      `improved ${row?.grade} (attempts ${row?.attempts?.map((a) => a.grade)}), worse+best ${best?.grade}, worse+latest ${latest?.grade}`);
  });
  await check('improvement: one student cannot see or touch another student\'s requests; staff list works; other roles are refused', async () => {
    const other = await call('POST', '/auth/login', null, { email: ctx.students[2].email, password: PASSWORD });
    const mine = await call('GET', '/improvements/mine', other.data.accessToken);
    const withdraw = await call('POST', `/improvements/${ctx.req._id}/cancel`, other.data.accessToken);
    const staff = await call('GET', '/improvements?status=Completed', ctx.super);
    const asTeacher = await call('GET', '/improvements', ctx.teacher);
    const teacherEligible = await call('GET', '/improvements/eligible', ctx.teacher);
    return pass(mine.data.items?.length === 0 && withdraw.status === 404 && staff.data.items?.length === 1 && asTeacher.status === 403 && teacherEligible.status === 403,
      `other student's list ${mine.data.items?.length}, withdraw someone else's ${withdraw.status}, staff list ${staff.data.items?.length}, teacher ${asTeacher.status}/${teacherEligible.status}`);
  });

  // ----- end of session rollover with the new naming
  await check('session end: ending Fall 2027 moves students to the next semester in Spring 2028 and keeps their roll numbers', async () => {
    const stu = await User.findById(ctx.students[3]._id).lean();
    const before = { roll: stu.rollNumber, sem: stu.currentSemester };
    const prev = await su('GET', `/sessions/${ctx.f27._id}/rollover`);
    const run = await su('POST', `/sessions/${ctx.f27._id}/rollover`);
    const after = await User.findById(stu._id).lean();
    return pass(prev.status === 200 && prev.data.next?.sessionId === 'S28' && run.status === 200 && after.rollNumber === before.roll && after.currentSemester === before.sem + 1,
      `preview next ${prev.data.next?.sessionId}, run ${run.status} moved ${run.data.promoted}, semester ${before.sem}→${after.currentSemester}, roll ${after.rollNumber}`);
  });

  // ----- teacher assignment shows up everywhere
  await check('assignment: giving a teacher a subject shows it on the offering, in the student\'s course list with the teacher, on the admin teacher list, and on the teacher\'s own dashboard', async () => {
    const fresh = await mkStudent('Assigned', { programId: ctx.cs, admissionSessionId: ctx.f27._id });
    const stuDoc = await User.findById(fresh.data.user._id).lean();
    const sectionId = String(stuDoc.sectionId || '');
    const sec = await mongoose.connection.db.collection('classsections').findOne({ _id: oid(sectionId) });
    const sem = { _id: sec?.semesterId };
    const cat = await mongoose.connection.db.collection('catalogcourses').findOne({ code: `VC${tag}1` });
    const mk0 = await call('POST', '/admin/faculty', ctx.super, {
      personal: { firstName: 'Assign', lastName: `Teach${tag}` },
      professional: { designation: 'Lecturer', empType: 'Permanent' },
      facultyDepartmentAssignments: [{ facultyId: ctx.facId, departmentIds: [ctx.depId] }],
    });
    const tId = mk0.data.faculty?.userId;
    await User.updateOne({ _id: tId }, { passwordHash: await bcrypt.hash(PASSWORD, 12), mustChangePassword: false });
    const mk = { data: { user: { _id: tId, email: mk0.data.loginEmail, name: (await User.findById(tId).lean())?.name } } };
    const tl = await call('POST', '/auth/login', null, { email: mk.data.user.email, password: PASSWORD });
    const a = await call('POST', '/teacher-assignments', ctx.super, { semesterId: String(sem._id), sectionId, catalogCourseId: String(cat._id), teacherId: tId });
    const off = await mongoose.connection.db.collection('courseofferings').findOne({ catalogCourseId: cat._id, sectionId: oid(sectionId) });
    const stuLogin = await call('POST', '/auth/login', null, { email: fresh.data.user.email, password: PASSWORD });
    const dash = await call('GET', '/dashboard/student', stuLogin.data.accessToken);
    const row = (dash.data.courses || []).find((c) => c.code === cat.code);
    const fac = await call('GET', '/admin/faculty', ctx.super);
    const prof = (fac.data.faculty || []).find((f) => String(f.userId) === String(tId));
    const tdash = await call('GET', '/dashboard/teacher', tl.data.accessToken);
    const mine = JSON.stringify(tdash.data).includes(cat.code);
    // An offering that lost its teacher (interrupted save) is repaired from the active allocation.
    await mongoose.connection.db.collection('courseofferings').updateOne({ _id: off._id }, { $set: { teacherId: null, status: 'Planned' } });
    await mongoose.connection.db.collection('courseallocations').updateMany({ offeringId: off._id }, { $set: { instructorRole: 'Assistant' } }); // only an assistant left
    const repaired = await require('../src/services/teacherAcademics').reconcileAssignments();
    const back = await mongoose.connection.db.collection('courseofferings').findOne({ _id: off._id });
    const healed = repaired >= 1 && String(back.teacherId) === String(tId) && back.status === 'Active';
    ctx.asg = { teacherId: tId, teacher: tl.data.accessToken, studentId: String(fresh.data.user._id), student: stuLogin.data.accessToken, offeringId: String(off._id), courseId: String(back.lmsCourseId || ''), semesterId: String(sem._id), roll: stuDoc.rollNumber };
    return pass(healed && a.status === 201 && String(off?.teacherId) === String(tId) && off?.status === 'Active' && row?.teacher?.name === mk.data.user?.name
      && prof?.courses?.some((c) => c.code === cat.code) && mine,
    `assign ${a.status}${a.data.error ? ' ' + a.data.error : ''}, offering teacher ${off?.teacherId ? 'set' : 'EMPTY'} status ${off?.status}, student sees teacher ${row?.teacher?.name || 'NO'}, admin profile courses ${prof?.courses?.length ?? 'none'}, teacher dashboard ${mine}, repair ${healed}`);
  });

  // ----- Feham AI chat
  await check('ai chat: a student who has saved no key of their own still gets an answer (the university key is used)', async () => {
    const up = await fetch('http://localhost:8000/health', { signal: AbortSignal.timeout(4000) }).then((r) => r.ok).catch(() => false);
    if (!up) return skip('the AI engine is not running on port 8000');
    const st = await mkStudent('Chatty', { programId: ctx.cs, admissionSessionId: ctx.f27._id });
    const lg = await call('POST', '/auth/login', null, { email: st.data.user?.email, password: PASSWORD });
    const r = await call('POST', '/ai/chat', lg.data.accessToken, { message: 'Reply with only the word: pong', contextView: { type: 'page', id: 'dashboard' }, history: [] }, { raw: true, timeoutMs: 120000 });
    const text = r.data.toString('utf8');
    return pass(r.status === 200 && /pong/i.test(text), `status ${r.status}, ${/pong/i.test(text) ? 'answer received' : text.slice(0, 200).replace(/\s+/g, ' ')}`);
  });

  await check('ai quiz: a student gets a practice quiz from a topic, from the quiz page and from the chat skill; wrong input 400', async () => {
    const up = await fetch('http://localhost:8000/health', { signal: AbortSignal.timeout(4000) }).then((r) => r.ok).catch(() => false);
    if (!up) return skip('the AI engine is not running on port 8000');
    const st = await mkStudent('Quizzy', { programId: ctx.cs, admissionSessionId: ctx.f27._id });
    const token = (await call('POST', '/auth/login', null, { email: st.data.user?.email, password: PASSWORD })).data.accessToken;
    const [page, chat, bad] = await Promise.all([
      call('POST', '/quizzes/generate', token, { sourceType: 'prompt', prompt: 'binary numbers', numQuestions: 2 }, { timeoutMs: 120000 }),
      call('POST', '/quizzes/assistant', token, { topic: 'photosynthesis', numQuestions: 2 }, { timeoutMs: 120000 }),
      call('POST', '/quizzes/assistant', token, { numQuestions: 2 }),
    ]);
    if ([page, chat].some((r) => r.status === 503 && r.data.code === 'AI_BUSY')) return skip('the AI provider is busy or its quota is used up');
    return pass([page, chat].every((r) => r.status === 201 && r.data.quiz?.questions?.length === 2 && r.data.quiz.mode === 'peer-to-peer') && bad.status === 400,
      `page ${page.status} ${page.data.code || ''}, chat ${chat.status} ${chat.data.code || ''}, no topic ${bad.status}`);
  });

  // ----- long admin lists, one page at a time
  await check('lists by page: users, offerings and allocations give the same rows page by page; the offering filters work on the server', async () => {
    const rows = await Promise.all(['users', 'offerings', 'allocations'].map(async (name) => {
      const all = (await su('GET', `/${name}`)).data.items;
      const first = (await su('GET', `/${name}?page=1&limit=5`)).data;
      const last = (await su('GET', `/${name}?page=${first.pages}&limit=5`)).data;
      const ids = all.map((x) => String(x._id));
      return { name, n: ids.length, ok: ids.length > 0 && first.total === ids.length && first.items.map((x) => String(x._id)).join() === ids.slice(0, 5).join()
        && last.items.map((x) => String(x._id)).join() === ids.slice((first.pages - 1) * 5).join() };
    }));
    const all = (await su('GET', '/offerings')).data.items;
    const one = all.find((o) => o.programId && o.sectionId?.semesterNumber);
    const q = `departmentId=${one.programId.departmentId}&semesterNumber=${one.sectionId.semesterNumber}&status=open&search=${encodeURIComponent(one.catalogCourseId.code)}`;
    const found = (await su('GET', `/offerings?page=1&${q}`)).data;
    const want = all.filter((o) => String(o.programId?.departmentId) === String(one.programId.departmentId) && (o.sectionIds?.[0] || o.sectionId)?.semesterNumber === one.sectionId.semesterNumber
      && !['Cancelled', 'Archived'].includes(o.status) && [o.offeringId, o.catalogCourseId?.code, o.catalogCourseId?.title, o.teacherId?.name].some((x) => String(x || '').toLowerCase().includes(one.catalogCourseId.code.toLowerCase())));
    return pass(rows.every((r) => r.ok) && found.total === want.length && want.length > 0, `${rows.map((r) => `${r.name} ${r.n} ${r.ok ? 'same' : 'DIFFERENT'}`).join(', ')}; filter ${found.total}/${want.length}`);
  });

  // ----- admin hub summary cards
  await check('hub stats: every admin hub returns its summary cards with real numbers; a bad hub is 400; teachers and students are refused', async () => {
    const hubs = ['structure', 'academics', 'people', 'teaching', 'communication', 'system'];
    const rs = await Promise.all(hubs.map((h) => call('GET', `/admin/hub-stats?hub=${h}`, ctx.super)));
    const okAll = rs.every((r) => r.status === 200 && Array.isArray(r.data.stats) && r.data.stats.length === 4 && r.data.stats.every((x) => x.label && x.value !== undefined))
      || rs.every((r) => r.status === 200 && r.data.stats.length >= 3);
    const people = rs[2].data.stats.find((x) => x.key === 'students');
    const acad = rs[1].data.stats.find((x) => x.key === 'terms');
    const bad = await call('GET', '/admin/hub-stats?hub=nope', ctx.super);
    const t = await call('GET', '/admin/hub-stats?hub=people', ctx.teacher || ctx.stu);
    return pass(okAll && people.value >= 1 && acad.value >= 1 && bad.status === 400 && [401, 403].includes(t.status),
      `${rs.map((r) => r.status).join(' ')} students=${people.value} terms=${acad.value} bad=${bad.status} nonAdmin=${t.status}`);
  });

  // ----- structure filters: faculty narrows programs, filtered course pages stay filtered
  await check('structure filters: programs by faculty show only that faculty; page 2 of a faculty-filtered course list holds only that faculty', async () => {
    const tag2 = `${tag}L`;
    const fac2 = await su('POST', '/faculties', { name: `Verify Law ${tag2}`, code: `VFL${tag}` });
    const dep2 = await su('POST', '/departments', { name: `Verify Law Dept ${tag2}`, code: `VDL${tag}`, facultyId: fac2.data.item?._id });
    const prog2 = await su('POST', '/programs', { name: 'Verify LLB', code: `LLB${tag}`, departmentId: dep2.data.item?._id, degreeLevel: 'BS', durationYears: 5, totalSemesters: 10 });
    const made = [];
    for (let i = 1; i <= 7; i += 1) {
      made.push(await su('POST', '/courses', { code: `VL${tag}${i}`, title: `Verify Law ${i}`, facultyId: fac2.data.item?._id, departmentId: dep2.data.item?._id }));
    }
    const progByFac2 = await su('GET', `/programs?facultyId=${fac2.data.item?._id}`);
    const progByFac1 = await su('GET', `/programs?facultyId=${ctx.facId}`);
    const p1 = await su('GET', `/courses?facultyId=${fac2.data.item?._id}&page=1&limit=5`);
    const p2 = await su('GET', `/courses?facultyId=${fac2.data.item?._id}&page=2&limit=5`);
    const f2 = String(fac2.data.item?._id);
    const ids2 = (progByFac2.data.items || []).map((x) => String(x._id));
    const ids1 = (progByFac1.data.items || []).map((x) => String(x._id));
    const onlyFac2 = (r) => (r.data.items || []).every((c) => String(c.facultyId?._id || c.facultyId) === f2);
    return pass(made.every((r) => r.status === 201)
      && ids2.length === 1 && ids2[0] === String(prog2.data.item?._id)
      && ids1.includes(String(ctx.cs)) && !ids1.includes(String(prog2.data.item?._id))
      && p1.data.total === 7 && p1.data.pages === 2 && p1.data.items.length === 5 && p2.data.items.length === 2 && onlyFac2(p1) && onlyFac2(p2),
    `programs fac2=${ids2.length} fac1=${ids1.length}; courses total=${p1.data.total} pages=${p1.data.pages} p1=${p1.data.items?.length} p2=${p2.data.items?.length} onlyFac2=${onlyFac2(p1) && onlyFac2(p2)}`);
  });

  // ----- regressions found in the post-merge audit
  await check('audit: teacher dashboard extras load; /ai/me lists AI features for teacher and student; assistant drafts route exists', async () => {
    const [extras, tMe, sMe, drafts] = await Promise.all([
      call('GET', '/teacher/dashboard-extras', ctx.teacher), call('GET', '/ai/me', ctx.teacher), call('GET', '/ai/me', ctx.stu), call('GET', '/ai/drafts', ctx.teacher),
    ]);
    return pass(extras.status === 200 && tMe.status === 200 && Array.isArray(tMe.data.features) && sMe.status === 200 && drafts.status === 200,
      `extras ${extras.status}, teacher /ai/me ${tMe.status} ${JSON.stringify(tMe.data.features)}, student ${sMe.status}, drafts ${drafts.status}`);
  });

  // ----- early warning (at-risk students)
  await check('early warning: 1 absence and 2 missed assignments make a student "High" with the reasons and classes-to-recover; teacher, admin and the student see it, nobody else; a warning is sent once a day', async () => {
    const A = ctx.asg;
    if (!A?.courseId) return pass(false, 'the assignment check did not leave a teacher, student and LMS course');
    const db = mongoose.connection.db;
    const past = new Date(Date.now() - 3 * DAY);
    await db.collection('assignments').insertMany([1, 2].map((i) => ({ courseId: oid(A.courseId), title: `Verify overdue ${i}`, description: '', dueAt: past, totalMarks: 10, allowLate: false, createdBy: oid(A.teacherId), targetOfferingIds: [], createdAt: past, updatedAt: past })));
    await db.collection('classattendances').insertOne({ offeringId: oid(A.offeringId), semesterId: oid(A.semesterId), date: new Date(`${ymd(past)}T00:00:00Z`), status: 'Submitted', records: [{ studentId: oid(A.studentId), status: 'Absent', source: 'teacher', markedAt: past }], takenBy: oid(A.teacherId), submittedAt: past, overrides: [] });
    const me = await call('GET', '/watch/me', A.student);
    const course = (me.data.courses || []).find((c) => String(c.offering._id) === A.offeringId);
    const tw = await call('GET', '/watch/teacher', A.teacher);
    const trow = (tw.data.students || []).find((r) => String(r.student._id) === A.studentId);
    const adm = await call('GET', `/watch/admin?q=${encodeURIComponent(A.roll)}`, ctx.super);
    const arow = (adm.data.students || []).find((r) => String(r.student._id) === A.studentId);
    const other = await call('GET', '/watch/me', ctx.stu);
    const otherSees = (other.data.courses || []).some((c) => String(c.offering._id) === A.offeringId);
    const w1 = await call('POST', '/watch/warnings', A.teacher, { offeringId: A.offeringId, studentIds: [A.studentId] });
    const w2 = await call('POST', '/watch/warnings', A.teacher, { offeringId: A.offeringId, studentIds: [A.studentId] });
    const notes = await db.collection('notifications').countDocuments({ userId: oid(A.studentId), type: 'academic-warning' });
    const [outsider, stuAsTeacher, stuAsAdmin, badLevel, badBody] = await Promise.all([
      call('POST', '/watch/warnings', ctx.teacher, { offeringId: A.offeringId, studentIds: [A.studentId] }),
      call('GET', '/watch/teacher', A.student),
      call('GET', '/watch/admin', A.student),
      call('GET', '/watch/teacher?level=Bad', A.teacher),
      call('POST', '/watch/warnings', A.teacher, { offeringId: A.offeringId, studentIds: { $ne: null } }),
    ]);
    const reasons = (course?.reasons || []).map((r) => r.text).join(' | ');
    return pass(me.status === 200 && course?.level === 'High' && course.attendance.percent === 0 && course.attendance.recoverIn === 3 && course.coursework.missed === 2
      && /Attendance 0%/.test(reasons) && /Missed 2 of 2/.test(reasons) && me.data.level === 'High'
      && trow?.level === 'High' && arow?.level === 'High' && !otherSees
      && w1.status === 200 && w1.data.sent === 1 && w2.data.sent === 0 && w2.data.alreadyWarnedToday === 1 && notes === 1
      && outsider.status === 403 && stuAsTeacher.status === 403 && stuAsAdmin.status === 403 && badLevel.status === 400 && badBody.status === 400,
    `student ${me.status} ${course?.level} att ${course?.attendance?.percent}% recover ${course?.attendance?.recoverIn} missed ${course?.coursework?.missed} [${reasons}]; teacher ${trow?.level}; admin ${adm.status} ${arow?.level}; other student sees ${otherSees}; warn ${w1.data.sent}/${w2.data.sent}+${w2.data.alreadyWarnedToday} notes ${notes}; refused ${[outsider, stuAsTeacher, stuAsAdmin, badLevel, badBody].map((r) => r.status).join(' ')}`);
  });

  // ----- fixes of the 2026-12-28 website test
  await check('teacher roster: real roll number, term, and the same attendance and risk level as the at-risk list; another teacher is refused', async () => {
    const A = ctx.asg;
    const [r, w, other] = await Promise.all([call('GET', `/courses/${A.courseId}/roster`, A.teacher), call('GET', '/watch/teacher', A.teacher), call('GET', `/courses/${A.courseId}/roster`, ctx.teacher)]);
    const row = (r.data.students || []).find((s) => String(s._id) === A.studentId);
    const risk = (w.data.students || []).find((x) => String(x.student._id) === A.studentId);
    return pass(r.status === 200 && row?.rollNumber === A.roll && row.risk?.level === 'High' && row.risk.level === risk?.level
      && row.attendancePercent === risk.attendance.percent && row.courseAverage === risk.average && r.data.terms?.length === 1 && r.data.totalSessions >= 1 && other.status === 403,
    `${row?.rollNumber}, ${row?.attendancePercent}% / ${risk?.attendance?.percent}%, ${row?.risk?.level} / ${risk?.level}, term ${r.data.terms}, sessions ${r.data.totalSessions}, other teacher ${other.status}`);
  });
  await check('logout: the access token stops working at once; other sessions keep working; a replaced session gets a clear reason', async () => {
    const { email } = await User.findById(ctx.asg.studentId).select('email').lean();
    const login = () => call('POST', '/auth/login', null, { email, password: PASSWORD });
    const cookie = (r) => ({ headers: { Cookie: refreshCookie(r) } });
    const first = await login();
    if (first.status !== 200) return pass(false, `login ${first.status} ${first.data.error}`);
    const second = await login();
    const replaced = await call('POST', '/auth/refresh', null, undefined, cookie(first));
    const renewed = await call('POST', '/auth/refresh', null, undefined, cookie(second));
    const before = await call('GET', '/auth/me', renewed.data.accessToken);
    const out = await call('POST', '/auth/logout', renewed.data.accessToken);
    const [renewedAfter, secondAfter, firstAfter, cookieAfter] = await Promise.all([
      call('GET', '/auth/me', renewed.data.accessToken), call('GET', '/auth/me', second.data.accessToken), // the same session, both of its tokens
      call('GET', '/auth/me', first.data.accessToken), call('POST', '/auth/refresh', null, undefined, cookie(renewed)),
    ]);
    const again = await login();
    const me = await call('GET', '/auth/me', again.data.accessToken);
    return pass(replaced.status === 401 && replaced.data.code === 'SESSION_REPLACED' && /another device/.test(replaced.data.error)
      && renewed.status === 200 && before.status === 200 && out.status === 200
      && renewedAfter.status === 401 && renewedAfter.data.code === 'SESSION_ENDED' && secondAfter.status === 401 && firstAfter.status === 200
      && cookieAfter.status === 401 && cookieAfter.data.code === 'SESSION_ENDED' && me.status === 200 && !JSON.stringify(me.data).includes('endedSessions'),
    `replaced ${replaced.data.code}; me ${before.status} → logout ${out.status} → ${renewedAfter.status}/${secondAfter.status}, other session ${firstAfter.status}, cookie ${cookieAfter.data.code}; new login ${me.status}`);
  });
  await check('session refresh: a reload before the new cookie arrived and several tabs at once stay logged in with one cookie; an older token, another login, a new password and a logout still end it', async () => {
    const jwt = require('jsonwebtoken');
    const crypto = require('crypto');
    const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
    const { email, _id } = await User.findById(ctx.asg.studentId).select('email').lean();
    const set = (fields) => User.collection.updateOne({ _id }, { $set: fields });
    const now = () => Math.floor(Date.now() / 1000);
    const login = () => call('POST', '/auth/login', null, { email, password: PASSWORD });
    const refresh = (cookie) => call('POST', '/auth/refresh', null, undefined, { headers: { Cookie: cookie } });
    // A session whose cookie is ten minutes old, as on a page that has been open for a while.
    const old = async () => {
      const { sid, sub, role, rem } = jwt.decode(refreshCookie(await login()).split('=')[1]);
      const t = jwt.sign({ sub, role, type: 'refresh', rem, sid, iat: now() - 600 }, process.env.JWT_SECRET, { expiresIn: '7d' });
      await set({ refreshTokenHash: sha(t), refreshIssuedAt: now() - 600, previousRefreshHash: null });
      return `refreshToken=${t}`;
    };
    const a = await old();
    const [r1, r2] = [await refresh(a), await refresh(a)]; // the first answer never reached the browser
    const r3 = await refresh(refreshCookie(r2));
    const reload = [r1, r2, r3].every((r) => r.status === 200) && refreshCookie(r1) !== a && refreshCookie(r2) === refreshCookie(r1);
    const works = (await call('GET', '/auth/me', r2.data.accessToken)).status;
    const b = await old();
    const tabs = await Promise.all([b, b, b, b].map(refresh));
    const oneCookie = tabs.every((r) => r.status === 200) && new Set(tabs.map(refreshCookie)).size === 1;
    await set({ refreshIssuedAt: now() - 61 });
    const late = await refresh(b);
    const c = await old();
    await refresh(c);
    await login();
    const other = await refresh(c); // replaced by another login within the minute
    const d = await old();
    const rd = await refresh(d);
    const changed = await call('POST', '/auth/change-password', rd.data.accessToken, { currentPassword: PASSWORD, newPassword: `${PASSWORD}x1` });
    const afterChange = await refresh(d);
    await set({ passwordHash: (await User.findById(ctx.students[0]._id).select('passwordHash').lean()).passwordHash });
    const e = await old();
    const re = await refresh(e);
    await call('POST', '/auth/logout', re.data.accessToken);
    const out = await refresh(e);
    const f = await old();
    await refresh(f);
    await set({ status: 'Suspended' });
    const off = await refresh(f);
    await set({ status: 'Active' });
    const codes = [late, other, afterChange, out, off].map((r) => `${r.status} ${r.data.code}`);
    const me = await call('GET', '/auth/me', (await login()).data.accessToken);
    return pass(reload && works === 200 && oneCookie && changed.status === 200
      && codes.join() === '401 SESSION_REPLACED,401 SESSION_REPLACED,401 SESSION_REPLACED,401 SESSION_ENDED,401 ACCOUNT_INACTIVE'
      && me.status === 200 && !/previousRefreshHash|refreshIssuedAt/.test(JSON.stringify(me.data)),
    `reload ${r1.status}/${r2.status}/${r3.status} same cookie ${reload}, page ${works}; four tabs ${tabs.map((r) => r.status)} one cookie ${oneCookie}; after 61 s ${codes[0]}; other login ${codes[1]}; new password ${changed.status} ${codes[2]}; logout ${codes[3]}; deactivated ${codes[4]}`);
  });
  await check('messages: no open check-in is a normal answer; wrong ids and logins are explained in plain words', async () => {
    const A = ctx.asg;
    const [open, id, mail, long, body] = await Promise.all([
      call('GET', `/courses/${A.courseId}/attendance/active`, A.student),
      call('GET', '/courses/not-an-id', A.student),
      call('POST', '/auth/login', null, { email: 'not an email@', password: 'x' }),
      call('POST', '/auth/login', null, { email: `${'a'.repeat(290)}@feham.edu`, password: 'x' }),
      call('POST', '/watch/warnings', A.teacher, { offeringId: 'nope', studentIds: [A.studentId] }),
    ]);
    const all = [id, mail, long, body];
    return pass(open.status === 200 && open.data.session === null && all.every((r) => r.status === 400 && r.data.code === 'VALIDATION_ERROR' && r.data.details?.[0]?.field && !/valid id|^\w+: /.test(r.data.error))
      && /could not be found/.test(id.data.error) && /^Email must be/.test(mail.data.error) && /^Email is too/.test(long.data.error) && /^Offering is not a valid choice/.test(body.data.error),
    `check-in ${open.status} ${JSON.stringify(open.data)}; ${all.map((r) => r.data.error).join(' | ')}`);
  });

  // ----- course feedback
  await check('course feedback: a student rates their own course once; results stay hidden below the minimum, then show averages and comments without student ids; closing stops new answers; only the right roles get in', async () => {
    const A = ctx.asg;
    if (!A?.offeringId) return pass(false, 'the assignment check did not leave a teacher, student and offering');
    const db = mongoose.connection.db;
    const setMin = await call('PATCH', '/feedback/settings', ctx.super, { minResponses: 2, open: true });
    const tSet = await call('PATCH', '/feedback/settings', A.teacher, { open: false });
    const stuDoc = await User.findById(A.studentId).lean();
    const second = await mkStudent('Feedback', { programId: stuDoc.programId, admissionSessionId: stuDoc.admissionSessionId });
    const secondDoc = await User.findById(second.data.user?._id).lean();
    await require('../src/services/autoEnroll').syncStudent(secondDoc._id, null);
    const enrolledB = await db.collection('courseenrollments').countDocuments({ offeringId: oid(A.offeringId), studentId: secondDoc._id, status: 'Enrolled' });
    const B = (await call('POST', '/auth/login', null, { email: second.data.user?.email, password: PASSWORD })).data.accessToken;
    const ratings = (v) => ({ content: v, teaching: v, engagement: v, assessment: v, overall: v });
    const mine = await call('GET', '/feedback/me', A.student);
    const listed = (mine.data.courses || []).find((c) => String(c.offering._id) === A.offeringId);
    const s1 = await call('POST', '/feedback', A.student, { offeringId: A.offeringId, ratings: ratings(5), comment: 'Clear lectures' });
    const dup = await call('POST', '/feedback', A.student, { offeringId: A.offeringId, ratings: ratings(4) });
    const t1 = await call('GET', '/feedback/teacher', A.teacher);
    const o1 = (t1.data.offerings || []).find((o) => String(o.offering._id) === A.offeringId);
    const s2 = await call('POST', '/feedback', B, { offeringId: A.offeringId, ratings: ratings(3), comment: 'More examples please' });
    const outsider = await call('POST', '/feedback', ctx.stu, { offeringId: A.offeringId, ratings: ratings(1) });
    const t2 = await call('GET', '/feedback/teacher', A.teacher);
    const o2 = (t2.data.offerings || []).find((o) => String(o.offering._id) === A.offeringId);
    const leaks = JSON.stringify(t2.data).includes(A.studentId) || JSON.stringify(t2.data).includes(String(secondDoc._id));
    const teacherName = (await User.findById(A.teacherId).lean()).name;
    const adm = await call('GET', `/feedback/admin?q=${encodeURIComponent(teacherName)}`, ctx.super);
    const arow = (adm.data.teachers || []).find((x) => String(x.teacher._id) === String(A.teacherId));
    const close = await call('PATCH', '/feedback/settings', ctx.super, { open: false });
    const third = await mkStudent('Late', { programId: stuDoc.programId, admissionSessionId: stuDoc.admissionSessionId });
    await require('../src/services/autoEnroll').syncStudent(third.data.user?._id, null);
    const C = (await call('POST', '/auth/login', null, { email: third.data.user?.email, password: PASSWORD })).data.accessToken;
    const closed = await call('POST', '/feedback', C, { offeringId: A.offeringId, ratings: ratings(2) });
    await call('PATCH', '/feedback/settings', ctx.super, { open: true, minResponses: 3 });
    const [badRating, stuAdmin, stuTeacher, teacherSubmit] = await Promise.all([
      call('POST', '/feedback', C, { offeringId: A.offeringId, ratings: { ...ratings(3), overall: 9 } }),
      call('GET', '/feedback/admin', A.student), call('GET', '/feedback/teacher', A.student), call('POST', '/feedback', A.teacher, { offeringId: A.offeringId, ratings: ratings(3) }),
    ]);
    return pass(setMin.status === 200 && tSet.status === 403 && enrolledB === 1 && listed && !listed.submitted
      && s1.status === 201 && dup.status === 409 && o1?.count === 1 && o1?.locked === true && !o1?.averages
      && s2.status === 201 && outsider.status === 404 && o2?.locked === false && o2?.averages?.content === 4 && o2?.score === 4 && o2?.comments?.length === 2 && !leaks
      && arow?.responses === 2 && arow?.score === 4 && close.status === 200 && close.data.open === false && closed.status === 409
      && badRating.status === 400 && stuAdmin.status === 403 && stuTeacher.status === 403 && teacherSubmit.status === 403,
    `settings ${setMin.status}/teacher ${tSet.status}; B enrolled ${enrolledB}; listed ${!!listed}; submit ${s1.status} dup ${dup.status}; after 1: count ${o1?.count} locked ${o1?.locked}; second ${s2.status} outsider ${outsider.status}; after 2: locked ${o2?.locked} content ${o2?.averages?.content} score ${o2?.score} comments ${o2?.comments?.length} leaks ${leaks}; admin ${adm.status} responses ${arow?.responses} score ${arow?.score}; closed ${closed.status}; refused ${[badRating, stuAdmin, stuTeacher, teacherSubmit].map((r) => r.status).join(' ')}`);
  });

  // ----- GPA planner (what-if)
  await check('gpa planner: a planned grade replaces a repeated course in the CGPA; semester GPA and target CGPA (reachable / not) are right; only the student\'s own courses and real grades are accepted', async () => {
    const A = ctx.asg;
    if (!A?.offeringId) return pass(false, 'the assignment check did not leave a student and offering');
    const db = mongoose.connection.db;
    const off = await db.collection('courseofferings').findOne({ _id: oid(A.offeringId) });
    // The setup course was created without credit hours; give it 3 so the GPA has weight.
    if (!(await db.collection('catalogcourses').findOne({ _id: off.catalogCourseId })).creditHours) await db.collection('catalogcourses').updateOne({ _id: off.catalogCourseId }, { $set: { creditHours: 3 } });
    const cat = await db.collection('catalogcourses').findOne({ _id: off.catalogCourseId });
    const ch = cat.creditHours || 0;
    const pastSem = new mongoose.Types.ObjectId();
    const base = { studentId: oid(A.studentId), semesterId: pastSem, publishedAt: new Date(), breakdown: [] };
    await db.collection('courseresults').insertMany([
      { ...base, offeringId: new mongoose.Types.ObjectId(), catalogCourseId: new mongoose.Types.ObjectId(), courseCode: `VPAST${tag}`, courseTitle: 'Verify Past', creditHours: 3, percentage: 62, grade: 'C', gradePoints: 2, passed: true },
      { ...base, offeringId: new mongoose.Types.ObjectId(), catalogCourseId: cat._id, courseCode: cat.code, courseTitle: cat.title, creditHours: ch, percentage: 51, grade: 'D', gradePoints: 1, passed: true },
    ]);
    const r2 = (n) => Math.round(n * 100) / 100;
    const plan = await call('GET', '/gpa/planner', A.student);
    const row = (plan.data.courses || []).find((c) => String(c.offeringId) === A.offeringId);
    const wA = await call('POST', '/gpa/what-if', A.student, { grades: [{ offeringId: A.offeringId, grade: 'A' }] });
    const tHigh = await call('POST', '/gpa/what-if', A.student, { grades: [], targetCgpa: 4 });
    const tOk = await call('POST', '/gpa/what-if', A.student, { grades: [], targetCgpa: 2 });
    const [badGrade, notMine, teacher, badTarget] = await Promise.all([
      call('POST', '/gpa/what-if', A.student, { grades: [{ offeringId: A.offeringId, grade: 'Z' }] }),
      call('POST', '/gpa/what-if', ctx.stu, { grades: [{ offeringId: A.offeringId, grade: 'A' }] }),
      call('GET', '/gpa/planner', A.teacher),
      call('POST', '/gpa/what-if', A.student, { grades: [], targetCgpa: 7 }),
    ]);
    const expectNow = r2((2 * 3 + 1 * ch) / (3 + ch));
    const expectA = r2((2 * 3 + 4 * ch) / (3 + ch));
    return pass(ch > 0 && plan.status === 200 && plan.data.currentCgpa === expectNow && row?.previous?.grade === 'D'
      && wA.status === 200 && wA.data.semesterGpa === 4 && wA.data.cgpa === expectA && wA.data.currentCgpa === expectNow
      && tHigh.data.target?.reachable === false && tOk.data.target?.reachable === true && tOk.data.target?.neededGpa === 2 && tOk.data.target?.grade === 'C'
      && badGrade.status === 400 && notMine.status === 404 && teacher.status === 403 && badTarget.status === 400,
    `credits ${ch}; planner ${plan.status} cgpa ${plan.data.currentCgpa} (expect ${expectNow}) repeat ${row?.previous?.grade}; with A: gpa ${wA.data.semesterGpa} cgpa ${wA.data.cgpa} (expect ${expectA}); target 4 reachable ${tHigh.data.target?.reachable}; target 2 needs ${tOk.data.target?.neededGpa} ${tOk.data.target?.grade}; refused ${[badGrade, notMine, teacher, badTarget].map((r) => r.status).join(' ')}`);
  });

  // ----- admin AI: person lookup and complete records (the AI chat's retrieval step)
  await check('admin ai: a request sentence or a misspelt name still finds the person; the AI tools are listed for admins only; any id or name finds the person; the full record and PDF come from the database; teachers and students are refused; every record view is logged', async () => {
    const A = ctx.asg;
    if (!A?.studentId) return pass(false, 'the assignment check did not leave a student');
    const db = mongoose.connection.db;
    const [stu, tch] = await Promise.all([
      db.collection('users').findOne({ _id: oid(A.studentId) }),
      db.collection('users').findOne({ _id: oid(A.teacherId) }),
    ]);
    const off = await db.collection('courseofferings').findOne({ _id: oid(A.offeringId) });
    const cat = await db.collection('catalogcourses').findOne({ _id: off.catalogCourseId });
    const [skSuper, skTeacher] = await Promise.all([call('GET', '/skills/active', ctx.super), call('GET', '/skills/active', A.teacher)]);
    const adminTools = ['admin_people_records', 'admin_teacher_allocation', 'admin_calendar_events'];
    const byRoll = await call('GET', `/admin-ai/people?q=${encodeURIComponent(A.roll)}`, ctx.super);
    const byCompact = await call('GET', `/admin-ai/people?q=${encodeURIComponent(A.roll.replace(/-/g, '').toLowerCase())}`, ctx.super);
    const lastWord = stu.name.split(' ').pop();
    const byName = await call('GET', `/admin-ai/people?q=${encodeURIComponent(lastWord)}&role=Student`, ctx.super);
    const tName = await call('GET', `/admin-ai/people?q=${encodeURIComponent(tch.name.split(' ')[0])}&role=Teacher`, ctx.super);
    // A whole request sentence, and a misspelt name (close match), still find the student.
    const nameWords = stu.name.split(' ').filter((w) => /^[a-z]{4,}$/i.test(w));
    const bySentence = await call('GET', `/admin-ai/people?q=${encodeURIComponent(`show me the report of ${stu.name}`)}&role=Student`, ctx.super);
    const misspelt = nameWords.map((w) => `${w.slice(0, 3)}zq${w.slice(3)}`).join(' ');
    const byClose = await call('GET', `/admin-ai/people?q=${encodeURIComponent(misspelt)}&role=Student&limit=25`, ctx.super);
    const closeHit = (byClose.data.items || []).find((i) => String(i._id) === String(A.studentId));
    const rec = await call('GET', `/admin-ai/people/${A.studentId}`, ctx.super);
    const recT = await call('GET', `/admin-ai/people/${A.teacherId}?view=sections`, ctx.super);
    const pdf = await call('GET', `/admin-ai/people/${A.studentId}/pdf`, ctx.super, undefined, { raw: true });
    const superId = (await db.collection('users').findOne({ role: 'Admin', adminType: 'SuperAdmin' }))._id;
    const [asTeacher, asStudent, adminTarget, tooShort, badId] = await Promise.all([
      call('GET', `/admin-ai/people?q=${encodeURIComponent(A.roll)}`, A.teacher),
      call('GET', `/admin-ai/people/${A.studentId}`, A.student),
      call('GET', `/admin-ai/people/${superId}`, ctx.super),
      call('GET', '/admin-ai/people?q=a', ctx.super),
      call('GET', '/admin-ai/people/nope', ctx.super),
    ]);
    const logged = await db.collection('auditlogs').countDocuments({ resource: 'person-record', resourceId: String(A.studentId) });
    const r = rec.data.record || {};
    const found = (res, id) => (res.data.items || []).some((i) => String(i._id) === String(id));
    const subject = (r.performance?.subjects || []).find((x) => x.code === cat.code);
    const tAssign = (recT.data.record?.teaching?.assignments || []).some((x) => x.code === cat.code);
    return pass(
      adminTools.every((x) => skSuper.data.enabledBuiltIns?.includes(x)) && !adminTools.some((x) => skTeacher.data.enabledBuiltIns?.includes(x))
      && found(byRoll, A.studentId) && byRoll.data.items[0]?.rollNumber === A.roll && found(byCompact, A.studentId) && found(byName, A.studentId) && found(tName, A.teacherId)
      && found(bySentence, A.studentId) && nameWords.length > 0 && closeHit?.match === 'close'
      && rec.status === 200 && r.type === 'Student' && r.academic?.rollNumber === A.roll && !!subject && r.fees?.recorded === false && rec.data.reportPage === `/admin/people/report/${A.studentId}`
      && recT.status === 200 && recT.data.record?.type === 'Teacher' && tAssign && Array.isArray(recT.data.sections) && recT.data.sections.length > 3
      && pdf.status === 200 && /application\/pdf/.test(pdf.headers.get('content-type')) && pdf.data.slice(0, 4).toString() === '%PDF'
      && asTeacher.status === 403 && asStudent.status === 403 && adminTarget.status === 404 && tooShort.status === 400 && badId.status === 400 && logged >= 2,
      `tools super ${adminTools.filter((x) => skSuper.data.enabledBuiltIns?.includes(x)).length}/3 teacher ${adminTools.filter((x) => skTeacher.data.enabledBuiltIns?.includes(x)).length}; roll ${found(byRoll, A.studentId)} compact ${found(byCompact, A.studentId)} name ${found(byName, A.studentId)} teacher ${found(tName, A.teacherId)} sentence ${found(bySentence, A.studentId)} close "${misspelt}" ${closeHit?.match}; record ${rec.status} ${r.type} subject ${!!subject} fees ${r.fees?.recorded}; teacher record ${recT.status} assignment ${tAssign} sections ${recT.data.sections?.length}; pdf ${pdf.status} ${pdf.headers.get('content-type')}; refused ${[asTeacher, asStudent, adminTarget, tooShort, badId].map((x) => x.status).join(' ')}; logged ${logged}`,
    );
  });

  // ----- speed caches never serve stale data
  await check('speed caches: a repeated dashboard read is served from the cache; any write clears it; a deactivated account is refused at once', async () => {
    const A = ctx.asg;
    const d1 = await call('GET', '/dashboard/student', A.student);
    const d2 = await call('GET', '/dashboard/student', A.student);
    const otherUser = await call('GET', '/dashboard/teacher', A.teacher);
    const thread = (await call('POST', '/ai/threads', A.student, { message: 'cache check' })).data.thread?._id;
    const d3 = await call('GET', '/dashboard/student', A.student);
    const off = await call('PATCH', `/academic/users/${A.studentId}/status`, ctx.super, { status: 'Inactive', reason: 'cache check' });
    const refused = await call('GET', '/dashboard/student', A.student);
    const on = await call('PATCH', `/academic/users/${A.studentId}/status`, ctx.super, { status: 'Active', reason: 'cache check' });
    const back = await call('GET', '/dashboard/student', A.student);
    if (thread) await call('DELETE', `/ai/threads/${thread}`, A.student);
    const same = JSON.stringify(d1.data) === JSON.stringify(d2.data);
    return pass(
      d1.status === 200 && d1.headers.get('x-cache') === 'MISS' && d2.headers.get('x-cache') === 'HIT' && same
      && otherUser.status === 200 && otherUser.headers.get('x-cache') === 'MISS'
      && !!thread && d3.headers.get('x-cache') === 'MISS'
      && off.status === 200 && refused.status === 401 && on.status === 200 && back.status === 200,
      `first ${d1.status}/${d1.headers.get('x-cache')} again ${d2.headers.get('x-cache')} same ${same}; teacher ${otherUser.status}/${otherUser.headers.get('x-cache')}; after write ${d3.headers.get('x-cache')}; deactivate ${off.status} → ${refused.status}; reactivate ${on.status} → ${back.status}`,
    );
  });

  // ----- AI chat history delete
  await check('ai chat history: a user renames or deletes one of their own chats or all of them; another user cannot delete it; bad ids are 400', async () => {
    const A = ctx.asg;
    const make = async (token, message) => (await call('POST', '/ai/threads', token, { message })).data.thread?._id;
    const [s1, s2, t1] = [await make(A.student, 'first chat'), await make(A.student, 'second chat'), await make(A.teacher, 'teacher chat')];
    if (!s1 || !s2 || !t1) return pass(false, `threads not created: ${s1} ${s2} ${t1}`);
    const renamed = await call('PATCH', `/ai/threads/${s2}`, A.student, { title: '  Exam   prep  notes ' });
    const renameForeign = await call('PATCH', `/ai/threads/${s2}`, A.teacher, { title: 'hijack' });
    const renameEmpty = await call('PATCH', `/ai/threads/${s2}`, A.student, { title: '   ' });
    const renameLong = await call('PATCH', `/ai/threads/${s2}`, A.student, { title: 'x'.repeat(81) });
    const s2Title = (await call('GET', `/ai/threads/${s2}`, A.student)).data.thread?.title;
    const foreign = await call('DELETE', `/ai/threads/${s1}`, A.teacher);
    const own = await call('DELETE', `/ai/threads/${s1}`, A.student);
    const again = await call('DELETE', `/ai/threads/${s1}`, A.student);
    const bad = await call('DELETE', '/ai/threads/nope', A.student);
    const all = await call('DELETE', '/ai/threads', A.student);
    const left = (await call('GET', '/ai/threads', A.student)).data.threads || [];
    const teacherLeft = (await call('GET', '/ai/threads', A.teacher)).data.threads || [];
    const teacherKept = teacherLeft.some((t) => String(t._id) === String(t1));
    await call('DELETE', `/ai/threads/${t1}`, A.teacher);
    return pass(
      foreign.status === 404 && own.status === 200 && again.status === 404 && bad.status === 400 && all.status === 200 && all.data.deleted >= 1
      && left.length === 0 && teacherKept
      && renamed.status === 200 && s2Title === 'Exam prep notes' && renameForeign.status === 404 && renameEmpty.status === 400 && renameLong.status === 400,
      `rename ${renamed.status} "${s2Title}" foreign ${renameForeign.status} empty ${renameEmpty.status} long ${renameLong.status}; foreign ${foreign.status} own ${own.status} again ${again.status} bad ${bad.status} all ${all.status}/${all.data.deleted} left ${left.length} teacher kept ${teacherKept}`,
    );
  });

  // ----- admin AI: teacher allocation
  await check('admin ai allocation: a course without a teacher shows up with ranked eligible teachers; assigning through the AI endpoint follows the normal rules; teachers and students are refused', async () => {
    const A = ctx.asg;
    if (!A?.offeringId) return pass(false, 'the assignment check did not leave an offering');
    const db = mongoose.connection.db;
    const off = await db.collection('courseofferings').findOne({ _id: oid(A.offeringId) });
    const cat = await db.collection('catalogcourses').findOne({ _id: off.catalogCourseId });
    const alloc = await db.collection('courseallocations').findOne({ offeringId: off._id, status: 'Active', instructorRole: { $ne: 'Assistant' } });
    if (!alloc) return pass(false, 'no active allocation to free');
    const freed = await call('DELETE', `/teacher-assignments/${alloc._id}`, ctx.super);
    await db.collection('courseofferings').updateOne({ _id: off._id }, { $set: { teacherId: null } });
    const gaps = await call('GET', `/admin-ai/allocation/gaps?q=${encodeURIComponent(cat.code)}`, ctx.super);
    const item = (gaps.data.items || []).find((i) => String(i.offeringId) === A.offeringId);
    const cand = item?.candidates?.find((c) => String(c.teacherId) === A.teacherId) || item?.candidates?.[0];
    const [asTeacher, asStudent, badBody] = await Promise.all([
      call('GET', '/admin-ai/allocation/gaps', A.teacher),
      call('POST', '/admin-ai/allocation/assign', A.student, { offeringId: A.offeringId, teacherId: A.teacherId }),
      call('POST', '/admin-ai/allocation/assign', ctx.super, { offeringId: { $ne: null }, teacherId: A.teacherId }),
    ]);
    const assigned = cand ? await call('POST', '/admin-ai/allocation/assign', ctx.super, { offeringId: A.offeringId, teacherId: String(cand.teacherId) }) : { status: 0, data: {} };
    const again = cand ? await call('POST', '/admin-ai/allocation/assign', ctx.super, { offeringId: A.offeringId, teacherId: String(cand.teacherId) }) : { status: 0 };
    const after = await call('GET', `/admin-ai/allocation/gaps?q=${encodeURIComponent(cat.code)}`, ctx.super);
    const stillOpen = (after.data.items || []).some((i) => String(i.offeringId) === A.offeringId);
    return pass(freed.status === 200 && gaps.status === 200 && gaps.data.canAssign === true && !!item && item.candidates.length > 0
      && assigned.status === 201 && assigned.data.item?.course?.code === cat.code && again.status >= 400 && again.status < 500 && !stillOpen
      && asTeacher.status === 403 && asStudent.status === 403 && badBody.status === 400,
    `freed ${freed.status}; gap listed ${!!item} candidates ${item?.candidates?.length} (${cand?.name}); assign ${assigned.status} ${assigned.data.item?.course?.code || assigned.data.error || ''}; repeat ${again.status}; still open ${stillOpen}; refused ${asTeacher.status} ${asStudent.status} ${badBody.status}`);
  });

  // ----- program timetable sheet + auto-generate + merges
  await check('timetable sheet: auto-generate merges one teacher\'s sections of a course, suggests a merge when teachers differ, places every class as a clash-free draft nobody sees; the admin moves one, accepts the suggestion and publishes; the sheet lists all 8 semesters; others are refused', async () => {
    const A = ctx.asg;
    if (!A?.semesterId) return pass(false, 'the assignment check did not leave a term');
    const db = mongoose.connection.db;
    const sem = await db.collection('semesters').findOne({ _id: oid(A.semesterId) });
    const mkTeacher = async (last) => {
      const r = await call('POST', '/admin/faculty', ctx.super, {
        personal: { firstName: 'Sheet', lastName: `${last}${tag}` }, professional: { designation: 'Lecturer', empType: 'Permanent' },
        facultyDepartmentAssignments: [{ facultyId: ctx.facId, departmentIds: [ctx.depId] }],
      });
      const id = r.data.faculty?.userId;
      await User.updateOne({ _id: id }, { passwordHash: await bcrypt.hash(PASSWORD, 12), mustChangePassword: false });
      const l = await call('POST', '/auth/login', null, { email: r.data.loginEmail, password: PASSWORD });
      return { id: String(id), token: l.data.accessToken };
    };
    const t1 = await mkTeacher('One'); const t2 = await mkTeacher('Two');
    // One after the other: the course endpoint numbers new courses in sequence.
    const cx = await su('POST', '/courses', { code: `SHX${tag}`, title: 'Sheet Data Structures', facultyId: ctx.facId, departmentId: ctx.depId });
    const cy = await su('POST', '/courses', { code: `SHY${tag}`, title: 'Sheet Operating Systems', facultyId: ctx.facId, departmentId: ctx.depId });
    const X = cx.data.item?._id; const Y = cy.data.item?._id;
    for (const programId of [ctx.cs, ctx.se]) for (const catalogCourseId of [X, Y]) await su('POST', '/curriculum', { programId, catalogCourseId, semesterNumber: 3 });
    const secErr = [];
    const mkSec = (name, programId) => su('POST', '/sections', { name, programId, sessionId: String(sem.sessionId), semesterId: A.semesterId, semesterNumber: 3, shift: 'Regular' })
      .then((r) => { if (!r.data.item?._id) secErr.push(`${name} ${r.status} ${r.data.error || ''}`); return String(r.data.item?._id || ''); });
    const s3a = await mkSec(`BSCS-3A${tag}`, ctx.cs); const s3b = await mkSec(`BSCS-3B${tag}`, ctx.cs); const se3 = await mkSec(`BSSE-3A${tag}`, ctx.se);
    if (!X || !Y || secErr.length || !t1.id || !t2.id) return pass(false, `setup: courses ${cx.status}/${cy.status} ${cx.data.error || ''}; teachers ${!!t1.id}/${!!t2.id}; sections ${secErr.join('; ')}`);
    const give = (sectionId, catalogCourseId, teacherId) => call('POST', '/teacher-assignments', ctx.super, { semesterId: A.semesterId, sectionId, catalogCourseId, teacherId });
    const gave = [await give(s3a, X, t1.id), await give(s3b, X, t1.id), await give(se3, X, t2.id), await give(s3a, Y, t1.id), await give(se3, Y, t2.id)]; // Y in BSCS-3B: no teacher
    for (const n of ['3S1', '3S2']) await call('POST', '/timetable/classrooms', ctx.super, { roomNumber: `${n}${tag}`, capacity: 50, floor: 3 });
    const offOf = (sectionId, cat) => db.collection('courseofferings').findOne({ catalogCourseId: oid(cat), sectionId: oid(sectionId) });
    const [xa, xb, , ya, yb, ys] = await Promise.all([offOf(s3a, X), offOf(s3b, X), null, offOf(s3a, Y), offOf(s3b, Y), offOf(se3, Y)]);

    const gen = await call('POST', '/timetable/auto-generate', ctx.super, { semesterId: A.semesterId, programId: String(ctx.cs) });
    const mergedX = (gen.data.merges?.merged || []).find((m) => m.course.code === `SHX${tag}`);
    const sugY = (gen.data.merges?.suggestions || []).find((s) => s.course.code === `SHY${tag}`);
    const noTeacher = (gen.data.skipped || []).some((s) => String(s.offeringId) === String(yb._id) && /teacher/i.test(s.reason));
    const sheet = await call('GET', `/timetable/sheet?semesterId=${A.semesterId}&programId=${ctx.cs}`, ctx.super);
    const s3 = (sheet.data.semesters || []).find((s) => s.number === 3);
    const rowOf = (off) => (s3?.rows || []).find((r) => String(r.offeringId) === String(off._id));
    const rxa = rowOf(xa); const rxb = rowOf(xb); const rya = rowOf(ya); const ryb = rowOf(yb);
    const sharedSlot = rxa?.schedule && rxb?.schedule && String(rxa.schedule._id) === String(rxb.schedule._id) && rxa.merged?.code === mergedX?.code
      && rxa.merged.partners.includes(`BSCS-3B${tag}`);
    // No two classes of the term share a teacher, a section or a room at the same time.
    const drafts = await db.collection('classschedules').find({ semesterId: oid(A.semesterId) }).toArray();
    const offs = await db.collection('courseofferings').find({ _id: { $in: drafts.map((d) => d.offeringId) } }).toArray();
    const mcs = await db.collection('mergedclasses').find({ status: 'Active' }).toArray();
    const keysOf = (d) => {
      const o = offs.find((x) => String(x._id) === String(d.offeringId));
      const m = mcs.find((x) => String(x.hostOfferingId) === String(o._id));
      return [`room:${d.roomId}`, ...[o.teacherId, ...(m?.teacherIds || [])].map((x) => `t:${x}`), ...[o.sectionId, ...(m?.sectionIds || [])].map((x) => `s:${x}`)];
    };
    let clashes = 0;
    drafts.forEach((a, i) => drafts.slice(i + 1).forEach((b) => {
      if (a.day === b.day && a.startMin < b.endMin && b.startMin < a.endMin && keysOf(a).some((k) => keysOf(b).includes(k))) clashes += 1;
    }));
    const hidden = await call('GET', '/timetable/my', t1.token);

    // The admin moves Y (BSCS-3A) to another free slot, accepts the merge suggestion, then publishes.
    const grid = await call('GET', `/timetable/grid?offeringId=${ya._id}`, ctx.super);
    const free = (grid.data.days || []).flatMap((d) => d.slots.map((s) => ({ ...s, day: d.day }))).find((s) => s.available && !(s.day === rya?.schedule?.day && s.key === rya?.schedule?.slotKey));
    const moved = free ? await call('PATCH', `/timetable/schedule/${rya.schedule._id}`, ctx.super, { day: free.day, slotKey: free.key, roomId: String(free.rooms[0]._id) }) : { status: 0, data: {} };
    const wrongTeacher = await call('POST', '/timetable/merge-suggestion', ctx.super, { offeringIds: [String(ya._id), String(ys._id)], teacherId: A.teacherId });
    const accepted = await call('POST', '/timetable/merge-suggestion', ctx.super, { offeringIds: [String(ya._id), String(ys._id)], teacherId: t1.id });
    const ysAfter = await db.collection('courseofferings').findOne({ _id: ys._id });
    const pub = await call('POST', '/timetable/publish', ctx.super, { semesterId: A.semesterId, programId: String(ctx.cs) });
    const seen = await call('GET', '/timetable/my', t1.token);
    const after = await call('GET', `/timetable/sheet?semesterId=${A.semesterId}&programId=${ctx.cs}`, ctx.super);
    const ryaAfter = (after.data.semesters || []).find((s) => s.number === 3)?.rows.find((r) => String(r.offeringId) === String(ya._id));
    const [asTeacher, genTeacher, badId, badBody] = await Promise.all([
      call('GET', `/timetable/sheet?semesterId=${A.semesterId}&programId=${ctx.cs}`, t1.token),
      call('POST', '/timetable/auto-generate', t1.token, { semesterId: A.semesterId }),
      call('GET', `/timetable/sheet?programId=nope`, ctx.super),
      call('POST', '/timetable/merge-suggestion', ctx.super, { offeringIds: [{ $ne: null }, String(ys._id)], teacherId: t1.id }),
    ]);
    return pass(gave.every((g) => g.status === 201) && gen.status === 200 && !!mergedX && mergedX.sections.length === 2 && !!sugY && sugY.teachers.length === 2 && noTeacher
      && sheet.status === 200 && sheet.data.semesters?.length === 8 && s3?.rows.length === 4 && sharedSlot && rya?.status === 'draft' && ryb?.status === 'unscheduled' && !ryb.teacher
      && clashes === 0 && hidden.status === 200 && hidden.data.regular.length === 0
      && moved.status === 200 && wrongTeacher.status === 400 && accepted.status === 201 && String(ysAfter.teacherId) === t1.id && String(ysAfter.mergedClassId || '') === String(accepted.data.item?._id)
      && pub.status === 200 && pub.data.published >= 2 && after.data.summary?.drafts === 0 && seen.data.regular.length >= 2 && ryaAfter?.status === 'published' && ryaAfter?.merged?.partners.includes(`BSSE-3A${tag}`)
      && asTeacher.status === 403 && genTeacher.status === 403 && badId.status === 400 && badBody.status === 400,
    `assign ${gave.map((g) => g.status)}; generate ${gen.status}${gen.data.error ? ' ' + gen.data.error : ''} merged ${mergedX?.code || 'NONE'} (${mergedX?.sections.length}) suggestion ${!!sugY} skipped-no-teacher ${noTeacher}; sheet ${sheet.status} semesters ${sheet.data.semesters?.length} sem3 rows ${s3?.rows.length} shared slot ${!!sharedSlot} Y ${rya?.status}/${ryb?.status}; drafts ${drafts.length} clashes ${clashes}; teacher sees before publish ${hidden.data.regular?.length}; move ${moved.status}${moved.data.error ? ' ' + moved.data.error : ''}; wrong teacher ${wrongTeacher.status}; accept ${accepted.status}${accepted.data.error ? ' ' + accepted.data.error : ''}; publish ${pub.status} ${pub.data.published} drafts left ${after.data.summary?.drafts}; teacher sees ${seen.data.regular?.length}; Y after ${ryaAfter?.status} with ${ryaAfter?.merged?.partners}; refused ${asTeacher.status} ${genTeacher.status} ${badId.status} ${badBody.status}`);
  });

  // ----- one section per program semester; the office divides it in two and joins it back
  await check('sections: a cohort stays in one section (a new student joins it even when full); the admin divides it in two under names they choose (students, enrollments and teachers follow), joins it back into one and renames it; missing, clashing and bad names, bad requests and other roles are refused', async () => {
    const A = ctx.asg;
    if (!A?.semesterId) return pass(false, 'the assignment check did not leave a term');
    const db = mongoose.connection.db;
    const sem = await db.collection('semesters').findOne({ _id: oid(A.semesterId) });
    const f = await call('POST', '/admin/faculty', ctx.super, {
      personal: { firstName: 'Divide', lastName: `Teacher${tag}` }, professional: { designation: 'Lecturer', empType: 'Permanent' },
      facultyDepartmentAssignments: [{ facultyId: ctx.facId, departmentIds: [ctx.depId] }],
    });
    const tId = String(f.data.faculty?.userId || '');
    const ca = await su('POST', '/courses', { code: `DVA${tag}`, title: 'Divide Compilers', facultyId: ctx.facId, departmentId: ctx.depId });
    const cb = await su('POST', '/courses', { code: `DVB${tag}`, title: 'Divide Networks', facultyId: ctx.facId, departmentId: ctx.depId });
    for (const catalogCourseId of [ca.data.item?._id, cb.data.item?._id]) await su('POST', '/curriculum', { programId: ctx.se, catalogCourseId, semesterNumber: 5 });
    const made = await su('POST', '/sections', { name: `DV${tag} Sem 5`, programId: ctx.se, sessionId: String(sem.sessionId), semesterId: A.semesterId, semesterNumber: 5, shift: 'Regular', maxCapacity: 4 });
    const secId = String(made.data.item?._id || '');
    if (!tId || !secId || !ca.data.item || !cb.data.item) return pass(false, `setup: teacher ${!!tId}; section ${made.status} ${made.data.error || ''}; courses ${ca.status}/${cb.status}`);
    for (const cat of [ca.data.item._id, cb.data.item._id]) await call('POST', '/teacher-assignments', ctx.super, { semesterId: A.semesterId, sectionId: secId, catalogCourseId: cat, teacherId: tId });
    const studs = [];
    for (let i = 0; i < 6; i += 1) studs.push(await mkStudent(`Div${i}`, { programId: ctx.se, admissionSessionId: String(sem.sessionId), currentSemester: 5, sectionId: secId }));
    // Seventh student, no section chosen: the section is full (capacity 4) but no second section is opened.
    const late = await mkStudent('DivLate', { programId: ctx.se, admissionSessionId: String(sem.sessionId), currentSemester: 5 });
    const lateDoc = await User.findById(late.data.user?._id).select('sectionId').lean();
    const sectionsBefore = await db.collection('classsections').countDocuments({ programId: oid(ctx.se), semesterId: oid(A.semesterId), semesterNumber: 5 });
    const offsA = await db.collection('courseofferings').find({ sectionId: oid(secId) }).toArray();

    const prev = await su('GET', `/sections/${secId}/split`);
    const [asTeacher, tooMany, badCount, selfJoin, otherClass, noName, clash, sameName, objName] = await Promise.all([
      call('POST', `/academic/sections/${secId}/split`, A.teacher, { moveCount: 3, newName: 'X' }),
      su('POST', `/sections/${secId}/split`, { moveCount: 7, newName: `DV${tag} Sem 5 B` }),
      su('POST', `/sections/${secId}/split`, { moveCount: { $gt: 0 }, newName: `DV${tag} Sem 5 B` }),
      su('POST', `/sections/${secId}/join`, { intoSectionId: secId }),
      su('POST', `/sections/${secId}/join`, { intoSectionId: String((await db.collection('classsections').findOne({ programId: oid(ctx.cs) }))._id) }),
      su('POST', `/sections/${secId}/split`, { moveCount: 3 }),
      su('POST', `/sections/${secId}/split`, { moveCount: 3, newName: `  dv${tag}   SEM 5 ` }),
      su('POST', `/sections/${secId}/split`, { moveCount: 3, keepName: `DV${tag} Blue`, newName: `dv${tag} blue` }),
      su('POST', `/sections/${secId}/split`, { moveCount: 3, newName: { $ne: '' } }),
    ]);
    const split = await su('POST', `/sections/${secId}/split`, { moveCount: 3, order: 'roll', keepTeachers: true, keepName: `DV${tag} Sem 5 Blue`, newName: `DV${tag} Sem 5 Green` });
    const keptName = (await db.collection('classsections').findOne({ _id: oid(secId) }))?.name;
    const newId = String(split.data.newSection?._id || '');
    const inNew = await User.countDocuments({ sectionId: oid(newId || secId) });
    const inOld = await User.countDocuments({ sectionId: oid(secId) });
    const offsB = newId ? await db.collection('courseofferings').find({ sectionId: oid(newId) }).toArray() : [];
    const movedIds = (await User.find({ sectionId: oid(newId || secId) }).select('_id').lean()).map((u) => u._id);
    const enr = (q) => db.collection('courseenrollments').countDocuments({ status: 'Enrolled', ...q });
    const newRows = await enr({ offeringId: { $in: offsB.map((o) => o._id) }, studentId: { $in: movedIds } });
    const oldRowsOfMoved = await enr({ offeringId: { $in: offsA.map((o) => o._id) }, studentId: { $in: movedIds } });
    const oldRows = await enr({ offeringId: { $in: offsA.map((o) => o._id) } });
    const sheet = await call('GET', `/timetable/sheet?semesterId=${A.semesterId}&programId=${ctx.se}`, ctx.super);
    const s5 = (sheet.data.semesters || []).find((x) => x.number === 5);

    const join = await su('POST', `/sections/${newId}/join`, { intoSectionId: secId, name: `DV${tag} Sem 5` });
    const back = await User.countDocuments({ sectionId: oid(secId) });
    const joinedName = (await db.collection('classsections').findOne({ _id: oid(secId) }))?.name;
    const renameClash = await su('PATCH', `/sections/${secId}`, { name: `dv${tag} sem 5 green (joined ${(await db.collection('classsections').findOne({ _id: oid(newId) }))?.sectionId})` });
    const renamed = await su('PATCH', `/sections/${secId}`, { name: `DV${tag} Sem 5 Morning` });
    const renamedBack = await su('PATCH', `/sections/${secId}`, { name: `DV${tag} Sem 5` });
    const gone = await db.collection('classsections').findOne({ _id: oid(newId) });
    const offsBAfter = await db.collection('courseofferings').find({ _id: { $in: offsB.map((o) => o._id) } }).toArray();
    const liveAlloc = await db.collection('courseallocations').countDocuments({ offeringId: { $in: offsB.map((o) => o._id) }, status: 'Active' });
    const oldRowsAfter = await enr({ offeringId: { $in: offsA.map((o) => o._id) } });
    const sheet2 = await call('GET', `/timetable/sheet?semesterId=${A.semesterId}&programId=${ctx.se}`, ctx.super);
    const s5b = (sheet2.data.semesters || []).find((x) => x.number === 5);
    return pass(studs.every((x) => x.status === 201) && String(lateDoc?.sectionId) === secId && sectionsBefore === 1 && offsA.length === 2
      && prev.status === 200 && prev.data.students === 7 && prev.data.suggested === 3 && prev.data.suggestedNames?.newName === `DV${tag} Sem 5 B` && prev.data.courses?.length === 2
      && asTeacher.status === 403 && tooMany.status === 400 && badCount.status === 400 && selfJoin.status === 400 && otherClass.status === 400
      && noName.status === 400 && noName.data.code === 'NAME_REQUIRED' && clash.status === 409 && clash.data.code === 'NAME_TAKEN' && sameName.status === 400 && sameName.data.code === 'SAME_NAME' && objName.status === 400
      && split.status === 201 && split.data.newSection?.name === `DV${tag} Sem 5 Green` && split.data.section?.name === `DV${tag} Sem 5 Blue` && keptName === `DV${tag} Sem 5 Blue` && inNew === 3 && inOld === 4 && offsB.length === 2
      && offsB.every((o) => String(o.teacherId) === tId) && split.data.kept?.length === 2 && newRows === 6 && oldRowsOfMoved === 0 && oldRows === 8
      && s5?.sections.length === 2 && s5.rows.length === 4
      && join.status === 200 && back === 7 && join.data.coursesJoined === 2 && gone?.status === 'Archived' && offsBAfter.every((o) => o.status === 'Cancelled') && liveAlloc === 0
      && oldRowsAfter === 14 && s5b?.sections.length === 1 && s5b.rows.length === 2
      && join.data.section?.name === `DV${tag} Sem 5` && joinedName === `DV${tag} Sem 5` && s5b.sections[0]?.name === `DV${tag} Sem 5`
      && renameClash.status === 409 && renamed.status === 200 && renamed.data.item?.name === `DV${tag} Sem 5 Morning` && renamedBack.status === 200,
    `students ${studs.map((x) => x.status).join(',')}; late in A ${String(lateDoc?.sectionId) === secId} (sections ${sectionsBefore}); preview ${prev.status} ${prev.data.students}/${prev.data.suggested} ${prev.data.suggestedNames?.newName}; refused ${asTeacher.status} ${tooMany.status} ${badCount.status} ${selfJoin.status} ${otherClass.status}; names ${noName.status}/${noName.data.code} ${clash.status}/${clash.data.code} ${sameName.status}/${sameName.data.code} ${objName.status}; split ${split.status}${split.data.error ? ' ' + split.data.error : ''} ${split.data.section?.name} + ${split.data.newSection?.name} (db ${keptName}) old ${inOld} new ${inNew} offerings ${offsB.length} kept ${split.data.kept?.length} rows new ${newRows} old-of-moved ${oldRowsOfMoved} old ${oldRows}; sheet sections ${s5?.sections.length} rows ${s5?.rows.length}; join ${join.status}${join.data.error ? ' ' + join.data.error : ''} back ${back} joined ${join.data.coursesJoined} gone ${gone?.status} copies ${offsBAfter.map((o) => o.status)} live alloc ${liveAlloc} rows ${oldRowsAfter}; sheet after ${s5b?.sections.length}/${s5b?.rows.length} ${s5b?.sections[0]?.name}; joined name ${joinedName}; rename clash ${renameClash.status} rename ${renamed.status} ${renamed.data.item?.name} back ${renamedBack.status}`);
  });

  // ----- timetable autopilot: empty semesters show their curriculum; open, assign teachers, generate (drafts only)
  await check('timetable autopilot: an empty semester shows its curriculum; autopilot opens its section ("CODE Sem 7") with the courses, assigns an eligible teacher, generates drafts only; a second open is skipped; teachers and bad input are refused', async () => {
    const db = mongoose.connection.db;
    const A = ctx.asg;
    const sem = await db.collection('semesters').findOne({ _id: oid(A.semesterId) });
    const prog = await db.collection('degreeprograms').findOne({ _id: oid(ctx.se) });
    const cc = await su('POST', '/courses', { code: `APC${tag}`, title: 'Autopilot Robotics', facultyId: ctx.facId, departmentId: ctx.depId, creditHours: 3 });
    await su('POST', '/curriculum', { programId: ctx.se, catalogCourseId: cc.data.item?._id, semesterNumber: 7 });
    const T = (body, tok = ctx.super) => call('POST', '/timetable/autopilot', tok, { semesterId: A.semesterId, programId: ctx.se, ...body });
    const sheet0 = await call('GET', `/timetable/sheet?semesterId=${A.semesterId}&programId=${ctx.se}`, ctx.super);
    const s7 = (sheet0.data.semesters || []).find((x) => x.number === 7);
    const [asTeacher, badList, badBool, badId] = await Promise.all([
      T({ openSemesters: [7] }, A.teacher), T({ openSemesters: ['x'] }), T({ assignTeachers: 'yes' }), call('POST', '/timetable/autopilot', ctx.super, { semesterId: A.semesterId, programId: { $ne: null } }),
    ]);
    const opened = await T({ openSemesters: [7] });
    const sec7 = opened.data.steps?.open?.opened?.[0];
    const again = await T({ openSemesters: [7] });
    const noCourses = await T({ openSemesters: [8] }); // semester 8 of the verify program has no curriculum course
    const off = await db.collection('courseofferings').findOne({ catalogCourseId: oid(cc.data.item?._id), semesterId: oid(A.semesterId) });
    const run = await T({ assignTeachers: true, generate: true });
    const offAfter = off ? await db.collection('courseofferings').findOne({ _id: off._id }) : null;
    const alloc = off ? await db.collection('courseallocations').countDocuments({ offeringId: off._id, status: 'Active' }) : 0;
    const slots = off ? await db.collection('classschedules').find({ offeringId: off._id }).toArray() : [];
    const sheet1 = await call('GET', `/timetable/sheet?semesterId=${A.semesterId}&programId=${ctx.se}`, ctx.super);
    const s7b = (sheet1.data.semesters || []).find((x) => x.number === 7);
    const mine = (run.data.steps?.teachers?.assigned || []).find((x) => x.code === `APC${tag}`);
    return pass(cc.status === 201 && s7 && s7.sections.length === 0 && s7.curriculum.some((c) => c.code === `APC${tag}`)
      && asTeacher.status === 403 && badList.status === 400 && badBool.status === 400 && badId.status === 400
      && opened.status === 200 && sec7?.section?.name === `${prog.code} Sem 7` && sec7.courses >= 1 && !!off && String(off.sectionId) === String(sec7.section._id)
      && again.status === 200 && again.data.steps.open.opened.length === 0 && /already has a section/i.test(again.data.steps.open.skipped?.[0]?.reason || '')
      && noCourses.status === 200 && noCourses.data.steps.open.opened.length === 0 && /no curriculum course/i.test(noCourses.data.steps.open.skipped?.[0]?.reason || '')
      && run.status === 200 && !!mine && !!offAfter?.teacherId && alloc === 1 && Array.isArray(run.data.steps.generate?.scheduled)
      && slots.every((x) => x.published === false) && s7b?.sections.length === 1 && s7b.curriculum.length === 0 && s7b.rows.some((r) => r.course.code === `APC${tag}` && r.teacher),
    `sheet before: sections ${s7?.sections.length} curriculum ${s7?.curriculum?.map((c) => c.code).join(',')}; refused ${asTeacher.status} ${badList.status} ${badBool.status} ${badId.status}; open ${opened.status}${opened.data.error ? ' ' + opened.data.error : ''} ${sec7?.section?.name} courses ${sec7?.courses}; again ${again.data.steps?.open?.opened?.length} ${again.data.steps?.open?.skipped?.[0]?.reason}; sem 8 ${noCourses.data.steps?.open?.skipped?.[0]?.reason}; run ${run.status}${run.data.error ? ' ' + run.data.error : ''} assigned ${run.data.steps?.teachers?.assigned?.length} (APC ${mine?.teacher?.name}) unassigned ${run.data.steps?.teachers?.unassigned?.length}; teacher ${!!offAfter?.teacherId} alloc ${alloc}; placed ${run.data.steps?.generate?.scheduled?.length} slots ${slots.length} drafts ${slots.every((x) => x.published === false)}; sheet after ${s7b?.sections.length}/${s7b?.rows.length} term ${sem?.name}`);
  });

  // ----- whole slots only: one class per room per slot
  await check('timetable slots: a class is a whole slot (9–12 or 12:30–3:30; weekend 9–2 or 3–8) or an own time chosen by the admin, which holds the room just as strictly; one room is never given twice, also when six are saved at the same moment, on a Saturday shared by both shifts, or against a makeup class; a shift with placed classes cannot change; a clashing draft is not published', async () => {
    const A = ctx.asg;
    if (!A?.semesterId) return pass(false, 'the assignment check did not leave a term');
    const db = mongoose.connection.db;
    const sem = await db.collection('semesters').findOne({ _id: oid(A.semesterId) });
    const sec = async (n, shift) => String((await su('POST', '/sections', { name: `SLOT-${n}-${tag}`, programId: ctx.se, sessionId: String(sem.sessionId), semesterId: A.semesterId, semesterNumber: 8, shift })).data.item?._id || '');
    const teacher = async (n) => {
      const r = await call('POST', '/admin/faculty', ctx.super, {
        personal: { firstName: `Slot${n}`, lastName: `Teacher${tag}` }, professional: { designation: 'Lecturer', empType: 'Permanent' },
        facultyDepartmentAssignments: [{ facultyId: ctx.facId, departmentIds: [ctx.depId] }],
      });
      return { id: String(r.data.faculty?.userId || ''), email: r.data.loginEmail };
    };
    // Eight regular classes and one weekend class: each with its own course, section and teacher, so only the room can clash.
    const c = [];
    for (let i = 0; i < 9; i += 1) {
      const shift = i === 8 ? 'Weekend' : 'Regular';
      const [sectionId, tch, course] = [await sec(i, shift), await teacher(i), await su('POST', '/courses', { code: `SLT${tag}${i}`, title: `Slot course ${i}`, facultyId: ctx.facId, departmentId: ctx.depId })];
      const off = await su('POST', '/offerings', { catalogCourseId: course.data.item?._id, sessionId: String(sem.sessionId), semesterId: A.semesterId, sectionId, teacherId: tch.id, status: 'Active' });
      c.push({ sectionId, tch, off: off.data.item?._id, status: off.status });
    }
    const room = async (n) => (await call('POST', '/timetable/classrooms', ctx.super, { roomNumber: `SL${n}${tag}`, capacity: 40, floor: 4 })).data.item?._id;
    const [r1, r2, r3] = [await room('A'), await room('B'), await room('C')];
    if (c.some((x) => x.status !== 201) || !r1 || !r3) return pass(false, `setup offerings ${c.map((x) => x.status)} rooms ${!!r1}/${!!r3}`);
    const add = (i, day, slotKey, roomId, extra = {}) => call('POST', '/timetable/schedule', ctx.super, { offeringId: c[i].off, day, slotKey, roomId, ...extra });

    // 1. Whole slots, or an own time that is asked for by name (CUSTOM). An own time blocks every class that touches it.
    const ten = await add(0, 1, 'CUSTOM', r1, { startTime: '10:00', duration: 120 });
    const sneak = await add(1, 1, 'R1', r1, { startTime: '10:00', duration: 60 });
    const early = await add(1, 1, 'CUSTOM', r1, { startTime: '07:30', duration: 120 });
    const touches = await add(1, 1, 'R1', r1);
    const asked = await call('GET', `/timetable/check-time?offeringId=${c[1].off}&day=1&startTime=11:30&duration=90`, ctx.super);
    const nine = await call('PATCH', `/timetable/schedule/${ten.data.item?._id}`, ctx.super, { slotKey: 'R1' });
    const inside = await add(1, 1, 'CUSTOM', r1, { startTime: '11:00', duration: 60 });
    const patch = await call('PATCH', `/timetable/schedule/${nine.data.item?._id}`, ctx.super, { startTime: '10:00', duration: 120 });
    const same = await add(1, 1, 'R1', r1);
    const second = await add(1, 1, 'R2', r1);
    const wholeSlots = ten.status === 201 && ten.data.item.time === '10:00 AM–12:00 PM' && sneak.status === 400 && sneak.data.code === 'INVALID_SLOT' && early.status === 400 && early.data.code === 'INVALID_TIME'
      && touches.status === 409 && (touches.data.conflicts || []).some((x) => x.type === 'room') && asked.status === 200 && asked.data.rooms.every((r) => String(r._id) !== String(r1)) && inside.status === 409 && patch.status === 400 && nine.status === 200 && nine.data.item.time === '9:00 AM–12:00 PM'
      && same.status === 409 && (same.data.conflicts || []).some((x) => x.type === 'room') && second.status === 201 && second.data.item.time === '12:30 PM–3:30 PM';
    const ClassSchedule = require('../src/models/ClassSchedule');
    const direct = await new ClassSchedule({ offeringId: c[2].off, semesterId: A.semesterId, shift: 'Regular', day: 1, slotKey: 'R1', startMin: 600, endMin: 720, roomId: r2 }).validate().then(() => 'saved', () => 'refused');

    // 2. Six people press Save for the same room and slot at the same moment.
    const race = await Promise.all([2, 3, 4, 5, 6, 7].map((i) => add(i, 2, 'R1', r2)));
    const won = race.filter((r) => r.status === 201).length;
    const inRoom = await db.collection('classschedules').countDocuments({ roomId: oid(r2), day: 2 });

    // 3. Saturday belongs to both shifts: 12:30–3:30 blocks 9–2 and 3–8 in the same room.
    const left = [2, 3, 4, 5, 6, 7].filter((i, n) => race[n].status !== 201);
    const sat = await add(left[0], 6, 'R2', r3);
    const [w1, w2, wMon, wR1] = [await add(8, 6, 'W1', r3), await add(8, 6, 'W2', r3), await add(8, 1, 'W1', r3), await add(8, 0, 'R1', r3)];
    const sun = await add(8, 0, 'W1', r3);
    const weekend = sat.status === 201 && w1.status === 409 && w2.status === 409 && wMon.status === 400 && wR1.status === 400 && sun.status === 201 && sun.data.item.time === '9:00 AM–2:00 PM';

    // 4. A makeup class holds its room too, for exactly its own time.
    const who = left[1];
    await User.updateOne({ _id: c[who].tch.id }, { passwordHash: await bcrypt.hash(PASSWORD, 12), mustChangePassword: false });
    const tok = (await call('POST', '/auth/login', null, { email: c[who].tch.email, password: PASSWORD })).data.accessToken;
    const rq = await call('POST', '/makeup/requests', tok, { offeringId: c[who].off, reason: 'Two lectures were missed', classesRequired: 1 });
    const id = rq.data.item?._id;
    await call('POST', `/makeup/requests/${id}/decide`, ctx.super, { decision: 'Approved' });
    let d = new Date(Math.max(new Date(sem.startDate), Date.now()) + 7 * DAY);
    const closed = new Set([...(sem.holidays || []), ...(sem.prepDays || [])].map((x) => ymd(x.date)));
    while (d.getUTCDay() !== 3 || closed.has(ymd(d))) d = new Date(d.getTime() + DAY);
    const book = (startMin, endMin) => call('POST', `/makeup/requests/${id}/sessions`, ctx.super, { sessions: [{ date: ymd(d), startMin, endMin, roomId: r1 }] });
    const part = await book(420, 540);
    const half = await book(540, 570);
    const full = await book(540, 720);
    const onMakeup = await add(left[2], 3, 'R1', r1);
    const moved = await call('PATCH', `/makeup/sessions/${full.data.sessions?.[0]?._id}`, ctx.super, { startMin: 660, endMin: 720 });
    const stillBusy = await add(left[2], 3, 'R1', r1);
    const beside = await add(left[2], 3, 'CUSTOM', r1, { startTime: '09:00', duration: 120 });
    const makeup = rq.status === 201 && part.status === 409 && part.data.sessions?.[0]?.problems.some((x) => x.type === 'time') && half.status === 409 && full.status === 201
      && onMakeup.status === 409 && (onMakeup.data.conflicts || []).some((x) => x.type === 'room' && /makeup/.test(x.message)) && moved.status === 200 && stillBusy.status === 409 && beside.status === 201;
    ctx.slots = { off: c[0].off, otherOff: c[who].off, tok, sessionId: String(sem.sessionId) };

    // 5. The shift of a section with placed classes stays; a draft that clashes is never published.
    const shift = await su('PATCH', `/sections/${c[0].sectionId}`, { shift: 'Weekend' });
    const bad = await db.collection('classschedules').insertOne({ offeringId: oid(c[left[3]].off), semesterId: oid(A.semesterId), shift: 'Regular', day: 1, slotKey: 'R1', startMin: 540, endMin: 720, roomId: oid(r1), published: false });
    const pubBad = await call('POST', '/timetable/publish', ctx.super, { semesterId: A.semesterId, sectionId: c[left[3]].sectionId });
    const still = await db.collection('classschedules').findOne({ _id: bad.insertedId });
    await db.collection('classschedules').deleteOne({ _id: bad.insertedId });
    const pub = await call('POST', '/timetable/publish', ctx.super, { semesterId: A.semesterId, sectionId: c[0].sectionId });
    const locks = await db.collection('timetablelocks').countDocuments();
    return pass(wholeSlots && direct === 'refused' && won === 1 && inRoom === 1 && race.every((r) => [201, 409].includes(r.status)) && weekend && makeup
      && shift.status === 409 && shift.data.code === 'SHIFT_IN_USE' && pubBad.status === 409 && /Room/.test(pubBad.data.error || '') && still.published === false && pub.status === 200 && pub.data.published === 1 && locks === 0,
    `own time 10–12 ${ten.status}, slot key with another time ${sneak.status}/${patch.status}, 7:30 ${early.status}, slot 1 beside it ${touches.status}, 11:00 inside a slot class ${inside.status}, slot 1 ${nine.data.item?.time}, same room ${same.status}, slot 2 ${second.data.item?.time}, 10:00 written directly ${direct}; six at once: ${race.map((r) => r.status)} (${inRoom} in the room); Saturday ${sat.status} then weekend ${w1.status}/${w2.status}, wrong day or slot ${wMon.status}/${wR1.status}, Sunday ${sun.data.item?.time}; makeup 7:00 / 30 minutes ${part.status}, half ${half.status}, whole ${full.status}, weekly on it ${onMakeup.status}, moved to 11–12 ${moved.status}; shift ${shift.status} ${shift.data.code}; publish clash ${pubBad.status} "${pubBad.data.error}", clean ${pub.status} ${pub.data.published}; locks left ${locks}`);
  });

  // ----- 14 classes: 7, midterms, 7, finals
  await check('class plan: a course has 14 weekly classes, 7 before the midterm exams and 7 before the finals, none in an exam week; exams that start before their classes are over are refused; only the course\'s own people see it', async () => {
    const S = ctx.slots;
    if (!S) return pass(false, 'the slot check did not leave a course');
    const get = (id, tok) => call('GET', `/timetable/class-plan/${id}`, tok);
    const [plan, own, stranger, student] = [await get(S.off, ctx.super), await get(S.otherOff, S.tok), await get(S.off, S.tok), await get(S.off, ctx.stu)];
    const list = plan.data.classes || [];
    const { midterm: mid, final: fin, totalClasses } = plan.data.plan || {};
    const shape = plan.status === 200 && totalClasses === 14 && list.length === 14 && new Set(list.map((x) => x.date)).size === 14
      && list.slice(0, 7).every((x) => x.date < mid.start) && list.slice(7).every((x) => x.date > mid.end && x.date < fin.start);
    // The register does not open on the class's weekday inside the midterm week.
    let d = new Date(mid.start);
    while (d.getUTCDay() !== plan.data.slot.day) d = new Date(d.getTime() + DAY);
    const exam = await call('GET', `/class-attendance/sheet?offeringId=${S.off}&date=${ymd(d)}`, ctx.super);
    // Exams too early: as an exam schedule and as dates of the session.
    const soon = new Date(new Date(list[6].date).getTime() - 7 * DAY);
    const sch = await call('POST', '/exam-schedules', ctx.super, { sessionId: S.sessionId, type: 'Midterm', title: `Too early ${tag}`, startDate: ymd(soon), endDate: ymd(new Date(soon.getTime() + 4 * DAY)), scope: { level: 'university' } });
    const ses = await su('PATCH', `/sessions/${ctx.f27._id}`, { midtermExamStart: '2027-10-05', midtermExamEnd: '2027-10-09' });
    const cal = (await call('GET', `/timetable/calendar?semesterId=${ctx.asg.semesterId}`, ctx.super)).data.semesters?.[0];
    return pass(shape && own.status === 200 && stranger.status === 404 && student.status === 404 && exam.status === 409 && exam.data.code === 'CLOSED_DAY'
      && sch.status === 400 && sch.data.code === 'EXAMS_TOO_EARLY' && ses.status === 400 && ses.data.code === 'EXAMS_TOO_EARLY' && cal?.weeks.length === 14 && cal.midtermExam.start === mid.start,
    `${list.length} classes: 1 on ${list[0]?.date}, 7 on ${list[6]?.date}, mids ${mid?.start}→${mid?.end}, 8 on ${list[7]?.date}, 14 on ${list[13]?.date}, finals ${fin?.start}; own teacher ${own.status}, other teacher ${stranger.status}, student ${student.status}; register in the exam week ${exam.status} ${exam.data.code}; early midterm ${sch.status}/${ses.status} "${sch.data.error}"`);
  });

  // ----- profile photos: own photo, the office for others, who may see whose
  await check('profile photos: a student and a teacher add, replace and remove their own; the office changes anybody\'s; others are refused; students do not see other students; a fake picture, a big file and bad ids are refused', async () => {
    const S = ctx.slots;
    if (!S) return pass(false, 'the slot check did not leave a teacher');
    const idOf = async (tok) => { const u = (await call('GET', '/auth/me', tok)).data.user || {}; return String(u._id || u.id); };
    const [stu, tea] = await Promise.all([idOf(ctx.stu), idOf(S.tok)]);
    const other = (await User.findOne({ role: 'Student', _id: mongoose.trusted({ $ne: oid(stu) }) }).select('_id').lean())._id;
    const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    const form = (bytes = PNG, type = 'image/png') => { const f = new FormData(); f.append('photo', new Blob([bytes], { type }), 'me.png'); return f; };
    const send = (who, tok, f = form()) => call('POST', `/photos/${who}`, tok, f);
    const see = async (id, tok) => (await call('GET', `/photos?ids=${id}`, tok)).data.photos?.[id];
    const file = async (url) => (await fetch(API.replace(/\/api$/, '') + url)).status;

    const first = await send('me', ctx.stu);
    const second = await send('me', ctx.stu);
    const files = [await file(first.data.url), await file(second.data.url)];
    const [byOffice, forTeacher] = [await send(String(other), ctx.super), await send(tea, ctx.super)];
    const profile = await call('GET', '/teacher/me', S.tok);
    const refused = [await send(tea, ctx.stu), await send(stu, S.tok), await send('me', ctx.stu, form(Buffer.from('<html>'))), await send('me', ctx.stu, form(PNG, 'text/html')),
      await send('me', ctx.stu, form(Buffer.concat([PNG, Buffer.alloc(5.1 * 1048576)]))), await call('GET', '/photos?ids=abc', ctx.stu), await call('GET', `/photos?ids=${stu}`)].map((r) => r.status);
    const seen = [await see(stu, ctx.stu), await see(tea, ctx.stu), await see(String(other), S.tok)];
    const hidden = await see(String(other), ctx.stu);
    const gone = [await call('DELETE', '/photos/me', ctx.stu), await call('DELETE', `/photos/${other}`, ctx.super), await call('DELETE', '/photos/me', S.tok)].map((r) => r.status);
    const after = [await see(stu, ctx.stu), await file(second.data.url)];
    return pass(first.status === 200 && second.status === 200 && files.join() === '404,200' && byOffice.status === 200 && forTeacher.status === 200
      && (!profile.data.faculty || profile.data.faculty.photo === forTeacher.data.url) && refused.join() === '403,403,400,400,413,400,401'
      && seen.every(Boolean) && hidden === '' && gone.every((x) => x === 200) && after.join() === ',404',
    `old/new file ${files}, office ${byOffice.status}/${forTeacher.status}, refused ${refused}, other student hidden: ${hidden === ''}, after removing "${after[0]}" and file ${after[1]}`);
  });

  // ----- timetable PDF: all semesters or a chosen list, A4 landscape, refused for teachers and bad lists
  await check('timetable PDF: all opened semesters or a chosen list download as a PDF (A4 landscape, named after the degree, term and semesters); bad lists and teachers are refused', async () => {
    const A = ctx.asg;
    const q = (extra) => `/timetable/sheet/pdf?semesterId=${A.semesterId}&programId=${ctx.se}${extra}`;
    const [all, some, one, badLayout, bad, asTeacher] = await Promise.all([
      call('GET', q(''), ctx.super, undefined, { raw: true }),
      call('GET', q('&semesters=5,7'), ctx.super, undefined, { raw: true }),
      call('GET', q('&layout=one'), ctx.super, undefined, { raw: true }),
      call('GET', q('&layout=poster'), ctx.super),
      call('GET', q('&semesters=1;drop'), ctx.super),
      call('GET', q(''), A.teacher),
    ]);
    const isPdf = (r) => r.status === 200 && r.headers.get('content-type') === 'application/pdf' && r.data.subarray(0, 5).toString() === '%PDF-';
    const landscape = (r) => /\/MediaBox \[0 0 841\.89 595\.28\]/.test(r.data.toString('latin1'));
    const pages = (r) => (r.data.toString('latin1').match(/\/Type \/Page\b/g) || []).length;
    const name = (r) => r.headers.get('content-disposition') || '';
    return pass(isPdf(all) && isPdf(some) && landscape(all) && /all-semesters\.pdf/.test(name(all)) && /sem-5-7\.pdf/.test(name(some)) && pages(some) >= 1 && pages(all) >= pages(some)
      && isPdf(one) && pages(one) === 1 && /one-page\.pdf/.test(name(one)) && badLayout.status === 400
      && /content-disposition/i.test(all.headers.get('access-control-expose-headers') || '')
      && bad.status === 400 && asTeacher.status === 403,
    `all ${all.status} ${all.headers.get('content-type')} ${pages(all)} page(s) landscape ${landscape(all)} ${name(all)}; 5,7 ${some.status} ${pages(some)} page(s) ${name(some)}; one page ${one.status} ${pages(one)} ${name(one)}; bad layout ${badLayout.status}; bad ${bad.status}; teacher ${asTeacher.status}`);
  });

  // ----- the student's own timetable sheet, PDF, calendar file and settings
  await check('student timetable: the own sheet has the office layout with only the student\'s courses; drafts stay hidden until published, then class, time, room and strength equal the office sheet; own PDF and calendar file; other roles are refused', async () => {
    const A = ctx.asg;
    const S7 = (await call('GET', `/timetable/sheet?semesterId=${A.semesterId}&programId=${ctx.se}`, ctx.super)).data.semesters.find((x) => x.number === 7);
    const made = await mkStudent('Ownsheet', { programId: ctx.se, sectionId: S7.sections[0]._id });
    const row = await mongoose.connection.db.collection('users').findOne({ role: 'Student', name: 'Verify Ownsheet' });
    ctx.own = { email: row.email, id: row._id };
    ctx.own.token = (await call('POST', '/auth/login', null, { email: row.email, password: PASSWORD })).data.accessToken;
    const T = ctx.own.token;
    const [draft, dash0, ics0] = await Promise.all([call('GET', '/timetable/my/sheet', T), call('GET', '/dashboard/student', T), call('GET', '/timetable/my/calendar.ics', T)]);
    const pub = await call('POST', '/timetable/publish', ctx.super, { semesterId: A.semesterId, programId: ctx.se });
    const [office, mine, dash, pdf, ics, badTerm, ...refused] = await Promise.all([
      call('GET', `/timetable/sheet?semesterId=${A.semesterId}&programId=${ctx.se}`, ctx.super), call('GET', '/timetable/my/sheet', T), call('GET', '/dashboard/student', T),
      call('GET', `/timetable/my/sheet/pdf?semesterId=${A.semesterId}`, T, undefined, { raw: true }), call('GET', '/timetable/my/calendar.ics', T, undefined, { raw: true }), call('GET', '/timetable/my/sheet/pdf?semesterId=x', T),
      call('GET', '/timetable/my/sheet', A.teacher), call('GET', '/timetable/my/sheet/pdf', ctx.super), call('GET', '/timetable/my/calendar.ics', A.teacher), call('GET', '/timetable/my/sheet'),
    ]);
    const officeRows = office.data.semesters.find((x) => x.number === 7).rows;
    const block = mine.data.terms?.[0];
    const rows = block?.semester.rows || [];
    const same = rows.every((r) => { const o = officeRows.find((x) => x.offeringId === r.offeringId); return o && o.classTitle === r.classTitle && (o.schedule?.time || '') === (r.schedule?.time || '') && (o.schedule?.room?.roomNumber || '') === (r.schedule?.room?.roomNumber || ''); });
    const text = ics.data.toString();
    const placed = rows.filter((r) => r.schedule).length;
    return pass(made.status === 201 && draft.status === 200 && draft.data.terms[0].summary.scheduled === 0 && !draft.data.terms[0].semester.rows.some((r) => r.schedule) && dash0.data.timetable.length === 0 && ics0.status === 404
      && pub.status === 200 && mine.data.terms.length === 1 && rows.length === officeRows.length && placed > 0 && same && mine.data.student.rollNumber === row.rollNumber
      && dash.data.timetable.length === placed && dash.data.timetable.every((x) => x.room) && dash.data.timetableStatus.scheduled === placed && dash.data.nextClasses.length > 0
      && pdf.status === 200 && pdf.data.subarray(0, 5).toString() === '%PDF-' && /my-timetable-/.test(pdf.headers.get('content-disposition'))
      && ics.status === 200 && (text.match(/BEGIN:VEVENT/g) || []).length >= placed && /LOCATION:Room/.test(text) && badTerm.status === 400 && refused.map((r) => r.status).join() === '403,403,403,401',
    `draft: ${JSON.stringify(draft.data.terms?.[0]?.summary)}, calendar ${ics0.status}; published: ${JSON.stringify(block?.summary)}, equals office sheet ${same}; dashboard rooms ${dash.data.timetable.map((x) => x.room)}; PDF ${pdf.status} ${pdf.headers.get('content-disposition')}; calendar ${ics.status}; bad term ${badTerm.status}; refused ${refused.map((r) => r.status)}`);
  });
  await check('calendar link: the same secret link on every click, readable without a login and equal to the file; a wrong key, another student\'s id and an old link after "new link" are refused; other roles get none', async () => {
    const T = ctx.own.token;
    const link = (tok, b = {}) => call('POST', '/timetable/my/calendar-link', tok, b);
    const [a, b] = await Promise.all([link(T), link(T)]);
    const path = String(a.data.path || '').replace(/^\/api/, '');
    const [, , id, file] = path.split('/');
    const read = (p) => call('GET', p, null, undefined, { raw: true });
    const [feed, own, wrong, other, short] = await Promise.all([read(path), call('GET', '/timetable/my/calendar.ics', T, undefined, { raw: true }),
      read(`/timetable-feed/${id}/${'A'.repeat(32)}.ics`), read(`/timetable-feed/${id.replace(/.$/, (c) => (c === '0' ? '1' : '0'))}/${file}`), read(`/timetable-feed/${id}/x.ics`)]);
    const plain = (r) => r.data.toString().replace(/DTSTAMP:\S+/g, '');
    const renewed = await link(T, { renew: true });
    const [old, fresh] = await Promise.all([read(path), read(String(renewed.data.path).replace(/^\/api/, ''))]);
    const refused = await Promise.all([link(ctx.asg.teacher), link(ctx.super), link(null), link(T, { renew: 'yes' })]);
    return pass(a.status === 200 && a.data.path === b.data.path && feed.status === 200 && /text\/calendar/.test(feed.headers.get('content-type')) && plain(feed) === plain(own) && /TZID=Asia\/Karachi/.test(plain(feed))
      && [wrong, other, old].every((r) => r.status === 404) && short.status === 400 && renewed.data.path !== a.data.path && fresh.status === 200 && refused.map((r) => r.status).join() === '403,403,401,400',
    `two clicks same link ${a.data.path === b.data.path}; feed ${feed.status}, equals the file ${plain(feed) === plain(own)}; wrong key ${wrong.status}, other id ${other.status}, bad form ${short.status}; old after renew ${old.status}, new ${fresh.status}; refused ${refused.map((r) => r.status)}`);
  });
  await check('student settings: saved per student and checked on the server; a muted notification is not delivered, exam news cannot be muted; own course names only for own courses; contact details reach the office report; other roles are refused', async () => {
    const T = ctx.own.token;
    const other = ctx.asg.teacher;
    const set = await call('PATCH', '/preferences', T, { mutedNotifications: ['timetable'], hiddenWidgets: ['streak'], textSize: 'large' });
    const mineRows = (await call('GET', '/timetable/my/sheet', T)).data.terms[0].semester.rows;
    const slot = mineRows.find((r) => r.schedule);
    const count = () => mongoose.connection.db.collection('notifications').countDocuments({ userId: ctx.own.id, type: 'timetable' });
    const before = await count();
    const removed = await call('DELETE', `/timetable/schedule/${slot.schedule._id}`, ctx.super); // tells the class, except who muted it
    await new Promise((r) => setTimeout(r, 800));
    const after = await count();
    const [bad1, bad2, bad3, bad4, foreign, course, contact, ...refused] = await Promise.all([
      call('PATCH', '/preferences', T, { mutedNotifications: ['exam'] }), call('PATCH', '/preferences', T, { textSize: 'huge' }), call('PATCH', '/preferences', T, {}), call('PATCH', '/preferences/contact', T, { phone: 'abc' }),
      call('PUT', `/preferences/courses/${ctx.asg.semesterId}`, T, { nickname: 'x' }), call('PUT', `/preferences/courses/${slot.offeringId}`, T, { nickname: ' Robo ', color: 'violet' }),
      call('PATCH', '/preferences/contact', T, { phone: '0300 1234567', emergencyName: 'Akram', emergencyPhone: '0321 7654321', role: 'Admin' }),
      call('GET', '/preferences', other), call('GET', '/preferences', ctx.super), call('GET', '/preferences'),
    ]);
    const back = await call('GET', '/preferences', T);
    const p = back.data.preferences;
    const user = await mongoose.connection.db.collection('users').findOne({ _id: ctx.own.id });
    const report = await call('GET', `/admin-ai/people/${ctx.own.id}?view=sections`, ctx.super);
    const inReport = JSON.stringify((report.data.sections || []).find((x) => /^Contact/.test(x.title)) || null);
    return pass(set.status === 200 && removed.status === 200 && after === before && [bad1, bad2, bad3, bad4].every((r) => r.status === 400) && foreign.status === 404 && course.status === 200 && contact.status === 200
      && p.textSize === 'large' && p.hiddenWidgets.join() === 'streak' && p.courses.length === 1 && p.courses[0].nickname === 'Robo' && back.data.account.contact.phone === '0300 1234567' && user.role === 'Student' && /0300 1234567/.test(inReport) && refused.map((r) => r.status).join() === '403,403,401',
    `saved ${JSON.stringify(p)}; muted: ${before} → ${after}; bad ${[bad1, bad2, bad3, bad4].map((r) => r.status)}; foreign course ${foreign.status}; contact ${contact.status} role ${user.role}; report ${report.status} ${inReport}; refused ${refused.map((r) => r.status)}`);
  });

  // ----- input validation on the new routes
  await check('record ids: after an older record is deleted a new one can be made; four made at the same moment all succeed; the same code three times gives one 201 and two 409', async () => {
    const mk = (code) => su('POST', '/faculties', { name: `Verify ids ${code}`, code });
    const first = await mk(`I1${tag}`); const second = await mk(`I2${tag}`);
    await su('DELETE', `/faculties/${first.data.item._id}`);
    const next = await mk(`I3${tag}`);
    const many = await Promise.all([4, 5, 6, 7].map((n) => mk(`I${n}${tag}`)));
    const same = await Promise.all([1, 2, 3].map(() => mk(`I8${tag}`)));
    const made = [second, next, ...many, ...same].map((r) => r.data.item).filter(Boolean);
    const distinct = new Set(made.map((i) => i.facultyId)).size === made.length;
    const gone = await Promise.all(made.map((i) => su('DELETE', `/faculties/${i._id}`)));
    return pass(next.status === 201 && many.every((r) => r.status === 201) && same.map((r) => r.status).sort().join() === '201,409,409' && distinct && gone.every((r) => r.data.success),
      `next ${next.status} ${next.data.error || ''}, together ${many.map((r) => r.status)}, same code ${same.map((r) => r.status)}, distinct ids ${distinct}`);
  });
  await check('deletes keep references: a department with a course, a course in a curriculum, a program with a curriculum and an offering of a finished term are archived; an unused department is really deleted', async () => {
    const mkDep = (n) => su('POST', '/departments', { name: `Verify ref ${n} ${tag}`, code: `R${n}${tag}`, facultyId: ctx.facId });
    const [dep, empty] = [await mkDep(1), await mkDep(2)].map((r) => r.data.item._id);
    const course = (await su('POST', '/courses', { code: `VR${tag}`, title: 'Verify reference', facultyId: ctx.facId, departmentId: dep })).data.item._id;
    const program = (await su('POST', '/programs', { name: `Verify ref ${tag}`, code: `RP${tag}`, departmentId: dep })).data.item._id;
    await su('POST', '/curriculum', { programId: program, catalogCourseId: course, semesterNumber: 1 });
    const kept = []; for (const p of [`/courses/${course}`, `/programs/${program}`, `/departments/${dep}`]) kept.push(await su('DELETE', p));
    const really = await su('DELETE', `/departments/${empty}`);
    const db = mongoose.connection.db; const off = oid(ctx.asg.offeringId); const before = await db.collection('courseofferings').findOne({ _id: off });
    const enrolled = (await db.collection('courseenrollments').find({ offeringId: off, status: 'Enrolled' }).project({ _id: 1 }).toArray()).map((x) => x._id);
    await db.collection('courseenrollments').updateMany({ _id: { $in: enrolled } }, { $set: { status: 'Completed' } });
    const finished = await su('DELETE', `/offerings/${ctx.asg.offeringId}`);
    const still = await db.collection('courseofferings').findOne({ _id: off });
    await db.collection('courseenrollments').updateMany({ _id: { $in: enrolled } }, { $set: { status: 'Enrolled' } });
    await db.collection('courseofferings').updateOne({ _id: off }, { $set: { status: before.status } });
    return pass(kept.every((r) => r.data.archived) && really.data.success && finished.data.archived && still?.status === 'Archived',
      `course/program/department archived ${kept.map((r) => !!r.data.archived)}, unused deleted ${!!really.data.success}, finished offering archived ${!!finished.data.archived}`);
  });
  await check('structure rules: a course cannot sit in a department of another faculty; a teacher cannot delete an office course but can delete their own', async () => {
    const other = (await su('POST', '/faculties', { name: `Verify other ${tag}`, code: `VX${tag}` })).data.item._id;
    const wrong = await su('POST', '/courses', { code: `VW${tag}`, title: 'Wrong place', facultyId: other, departmentId: ctx.depId });
    const cat = (await mongoose.connection.db.collection('catalogcourses').findOne({ code: `VC${tag}1` }))._id;
    const move = await su('PATCH', `/courses/${cat}`, { facultyId: other });
    const official = await call('DELETE', `/courses/${ctx.asg.courseId}`, ctx.asg.teacher);
    const own = await call('POST', '/courses', ctx.asg.teacher, { title: `Own course ${tag}`, description: 'x' });
    const removed = await call('DELETE', `/courses/${own.data.course?._id}`, ctx.asg.teacher);
    return pass(wrong.status === 400 && move.status === 400 && official.status === 409 && own.status === 201 && removed.status === 200,
      `create ${wrong.status}, move ${move.status}, office course ${official.status}, own ${own.status}/${removed.status}`);
  });

  await check('admission without an email service: the form asks for no code and says so; a phone number is needed; the office sees the email as not checked; approve gives the login to the office; nothing claims an email', async () => {
    const section = await mongoose.connection.db.collection('classsections').findOne({ status: 'Active', programId: { $ne: null } });
    const wasOpen = (await call('GET', '/admissions/public')).data.open;
    if (!wasOpen) await call('PATCH', '/settings', ctx.super, { admissionsOpen: true });
    const info = await call('GET', '/admissions/public');
    const code = await call('POST', '/admissions/public/email-code', null, { email: `phone${tag}@verify.test` });
    const body = { name: 'Verify Phone Applicant', email: `phone${tag}@verify.test`, programId: String(section.programId) };
    const noPhone = await call('POST', '/admissions/public/apply', null, body);
    const shortPhone = await call('POST', '/admissions/public/apply', null, { ...body, phone: 'abc12' });
    const sent = await call('POST', '/admissions/public/apply', null, { ...body, phone: '0300-1234567' });
    const again = await call('POST', '/admissions/public/apply', null, { ...body, phone: '0300-1234567' });
    if (!wasOpen) await call('PATCH', '/settings', ctx.super, { admissionsOpen: false });
    const app = (await call('GET', `/admissions?q=${sent.data.applicationNo}`, ctx.super)).data.items?.[0];
    const review = await call('PATCH', `/admissions/${app?._id}`, ctx.super, { status: 'UnderReview' });
    const ok = await call('POST', `/admissions/${app?._id}/approve`, ctx.super, { sectionId: String(section._id) });
    const write = await call('POST', `/admissions/${app?._id}/email`, ctx.super, { subject: 'Hello', message: 'A message' });
    const login = await call('POST', '/auth/login', null, { email: ok.data.student?.email, password: ok.data.temporaryPassword });
    return pass(write.status === 503 && write.data.code === 'EMAIL_NOT_CONFIGURED' && info.data.emailCheck === false && code.status === 503 && code.data.code === 'EMAIL_NOT_CONFIGURED' && noPhone.status === 400 && shortPhone.status === 400
      && sent.status === 201 && !('emailSent' in sent.data) && again.status === 409 && app?.emailVerified === false && app?.emails?.length === 0
      && review.status === 200 && !('emailSent' in review.data) && ok.status === 200 && !('emailSent' in ok.data) && ok.data.item?.emails?.length === 0 && login.status === 200,
    `code step ${info.data.emailCheck}, code route ${code.status}, no phone ${noPhone.status}, short phone ${shortPhone.status}, apply ${sent.status}, again ${again.status}, checked ${app?.emailVerified}, review ${review.status}, approve ${ok.status}, login ${login.status}`);
  });

  await check('validation: the new routes reject bad ids, operators and enums with 400', async () => {
    const r = await Promise.all([
      call('GET', '/academic/batches/not-an-id/students', ctx.super),
      call('POST', '/exam-schedules', ctx.super, { sessionId: { $gt: '' }, type: 'Midterm', title: 'x', startDate: '2027-01-01', endDate: '2027-01-02' }),
      call('POST', '/exam-schedules', ctx.super, { sessionId: ctx.f27._id, type: 'Quiz', title: 'x', startDate: '2027-01-01', endDate: '2027-01-02' }),
      call('POST', '/improvements', ctx.stu, { resultId: { $ne: null } }),
      call('POST', `/academic/sessions/${ctx.f27._id}/status`, ctx.super, { action: 'postpone', days: 9999 }),
      call('GET', '/exam-schedules?type=a&type=b', ctx.super),
    ]);
    return pass(r.every((x) => x.status === 400), r.map((x) => x.status).join(' '));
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
      const models = [User, AcademicSession, AdmissionBatch, RollNumberLedger, ExamSchedule, ImprovementRequest, CourseResult];
      // init() caches its first result, so retries build the indexes directly.
      await Promise.all(models.map((M) => (attempt === 1 ? M.init() : M.createIndexes())));
      break;
    } catch (err) {
      if (attempt >= 15 || !/being dropped/i.test(err.message)) throw err;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  const server = startServer(uri);
  let exitCode = 1;
  try {
    await server.ready;
    await runChecks();
  } catch (err) {
    results.push({ name: 'setup', result: 'FAIL', detail: err.message });
    console.error(`\nSetup failed: ${err.message}\n--- test server log ---\n${server.getLog().slice(-2000)}`);
  } finally {
    // A server that stopped by itself makes every later check fail with "fetch failed": show why.
    if (server.child.exitCode !== null || server.child.signalCode) console.error(`\nThe test server stopped by itself (code ${server.child.exitCode}, signal ${server.child.signalCode})\n--- test server log ---\n${server.getLog().slice(-3000)}`);
    server.child.kill();
    // VERIFY_KEEP=1 leaves the test data in feham_verify for a manual / browser look (the next run empties it first).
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
