#!/usr/bin/env node
/**
 * Feham end-to-end API verification (`npm run verify` in server/): terms, roll numbers, exam schedules, improvements.
 * (The older, wider suite is scripts/verify-legacy.js — it still checks modules that were removed and is retired.)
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
const AcademicSession = require('../src/models/AcademicSession');
const AdmissionBatch = require('../src/models/AdmissionBatch');
const RollNumberLedger = require('../src/models/RollNumberLedger');
const ExamSchedule = require('../src/models/ExamSchedule');
const ImprovementRequest = require('../src/models/ImprovementRequest');
const CourseResult = require('../src/models/CourseResult');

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
    env: { ...process.env, MONGODB_URI: uri, PORT, NODE_ENV: 'development', STRIPE_SECRET_KEY: '', SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '', EMAIL_CODE_RATE_LIMIT_MAX: '1000', ALLOW_SELF_REGISTRATION: 'false', AUTH_RATE_LIMIT_MAX: '1000', FEE_REMINDERS: 'off' },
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

  // ----- input validation on the new routes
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
    server.child.kill();
    // VERIFY_KEEP=1 leaves the test data in feham_verify for a manual / browser look (the next run empties it first).
    const keep = process.env.VERIFY_KEEP === '1';
    if (!keep) await dropVerifyDatabase().catch((e) => console.error(`cleanup: could not empty "${VERIFY_DB}": ${e.message}`));
    await mongoose.disconnect();
    const count = (r) => results.filter((x) => x.result === r).length;
    console.log('\n' + '-'.repeat(60));
    console.table(results.map(({ name, result }) => ({ result, check: name })));
    console.log(`${count('PASS')} passed, ${count('SKIPPED')} skipped, ${count('FAIL')} failed (${results.length} checks). ${keep ? `Test data KEPT in ${VERIFY_DB} (logins verify-<who>-${RUN_STAMP}@feham.test).` : 'Test data removed.'}`);
    exitCode = count('FAIL') ? 1 : 0;
    process.exit(exitCode);
  }
})();
