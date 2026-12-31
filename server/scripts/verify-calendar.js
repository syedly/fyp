#!/usr/bin/env node
/**
 * `npm run verify:calendar`: academic calendar, the 14 classes of a course, holidays and makeup classes, and what a
 * Faculty Dean / office account can reach. Same rules as verify-ums.js: its own database ("feham_verify_cal") on the same
 * cluster, its own server on port 5056, no email, everything removed afterwards. Never prints .env values.
 */
const path = require('path');
const { spawn } = require('child_process');

const SERVER_DIR = path.join(__dirname, '..');
require('dotenv').config({ path: path.join(SERVER_DIR, '.env'), quiet: true });
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { resolveMongoUri } = require('../src/config/db');
const User = require('../src/models/User');

const VERIFY_DB = process.env.VERIFY_CAL_DB_NAME || 'feham_verify_cal';
const PORT = process.env.VERIFY_CAL_PORT || '5056';
const API = `http://localhost:${PORT}/api`;
const PASSWORD = process.env.VERIFY_PASSWORD || `Vf9${require('crypto').randomBytes(9).toString('hex')}`;
const URI_RE = /^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/([^?]*))?(\?.*)?$/;

const results = [];
async function check(name, fn) {
  try {
    const [ok, detail] = await fn();
    results.push({ name, result: ok ? 'PASS' : 'FAIL', detail });
  } catch (err) { results.push({ name, result: 'FAIL', detail: `error: ${err.message}` }); }
  const r = results[results.length - 1];
  console.log(`${r.result} ${r.name}  —  ${r.detail}`);
}
async function call(method, p, token, body) {
  const res = await fetch(API + p, {
    method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(40000),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

const DAY = 86400000;
const ymd = (d) => new Date(d).toISOString().slice(0, 10);
const shift = (d, n) => ymd(new Date(`${ymd(d)}T00:00:00Z`).getTime() + n * DAY);
const weekday = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
/** The same work for many items, four at a time. */
async function inBatches(list, fn, size = 4) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(...await Promise.all(list.slice(i, i + size).map(fn)));
  return out;
}
const oid = (v) => new mongoose.Types.ObjectId(String(v));
const col = (n) => mongoose.connection.db.collection(n);

async function runChecks() {
  const stamp = Date.now();
  const tag = String(stamp).slice(-5);
  const c = {};
  const S = (m, p, b) => call(m, p, c.super, b);
  const login = async (email) => (await call('POST', '/auth/login', null, { email, password: PASSWORD })).data.accessToken;
  const must = (r, what) => { if (r.status >= 300) throw new Error(`${what}: ${r.status} ${r.data.error || ''}`); return r.data; };
  const bell = async (userId, rx) => (await col('notifications').find({ userId: oid(userId) }).toArray()).filter((n) => rx.test(`${n.title} ${n.body}`)).length;
  const titles = async (tok, from, to, type) => (await call('GET', `/calendar/events?from=${from}&to=${to}`, tok)).data.items?.filter((e) => !type || e.type === type) || [];
  const today = ymd(new Date());

  await check('setup: two faculties, each with a department, a program, courses and a teacher; rooms', async () => {
    await User.create({ name: 'Cal Super', email: `cal-super-${stamp}@feham.test`, passwordHash: await bcrypt.hash(PASSWORD, 12), role: 'Admin', adminType: 'SuperAdmin' });
    c.super = await login(`cal-super-${stamp}@feham.test`);
    const area = async (k, code) => {
      const f = must(await S('POST', '/academic/faculties', { name: `Cal ${k} ${tag}`, code: `${k}${tag}` }), 'faculty').item._id;
      const d = must(await S('POST', '/academic/departments', { name: `Cal dept ${k} ${tag}`, code: `D${k}${tag}`, facultyId: f }), 'department').item._id;
      const p = must(await S('POST', '/academic/programs', { name: `Cal BS ${k}`, code, departmentId: d, degreeLevel: 'BS', durationYears: 4, totalSemesters: 8 }), 'program').item._id;
      const mk = (n) => S('POST', '/academic/courses', { code: `${k}${tag}${n}`, title: `${k} course ${n}`, facultyId: f, departmentId: d, creditHours: 3, objectives: `Objectives of ${k}${n}`, recommendedBooks: 'Book A', assessmentCriteria: 'Midterm 30, Final 50, Work 20' });
      const courses = (await Promise.all([1, 2].map(mk))).map((r) => must(r, 'course').item._id);
      const t = must(await S('POST', '/admin/faculty', { personal: { firstName: `Cal${k}`, lastName: `Teacher${tag}` }, professional: { designation: 'Lecturer', empType: 'Permanent' }, facultyDepartmentAssignments: [{ facultyId: f, departmentIds: [d] }] }), 'teacher');
      await User.updateOne({ _id: t.faculty.userId }, { passwordHash: await bcrypt.hash(PASSWORD, 12), mustChangePassword: false });
      return { f, d, p, courses, teacher: String(t.faculty.userId), tok: await login(t.loginEmail) };
    };
    c.cs = await area('CS', 'BSCS'); c.bus = await area('BU', 'BBA');
    c.rooms = (await Promise.all(['A', 'B', 'C'].map((n) => S('POST', '/timetable/classrooms', { roomNumber: `CAL${n}${tag}`, capacity: 40, floor: 1 })))).map((r) => must(r, 'room').item._id);
    return [true, `faculties 2, courses 4, rooms ${c.rooms.length}`];
  });

  // ───── 1. Fall 2028: dates, 14 classes, midterm period
  await check('term: Fall 2028 is saved with its own class start, midterm period, start of the last seven weeks, finals and holidays; an earlier session keeps its dates', async () => {
    const old = must(await S('POST', '/academic/sessions', { season: 'Fall', year: 2027 }), 'F27').item;
    const before = JSON.stringify(await col('semesters').findOne({ semesterId: 'F27' }));
    const r = await S('POST', '/academic/sessions', {
      season: 'Fall', year: 2028, startDate: '2028-09-01', endDate: '2029-01-31', classesStart: '2028-09-04', midtermExamStart: '2028-10-23', midtermExamEnd: '2028-10-31',
      finalClassesStart: '2028-11-06', finalExamStart: '2028-12-27', finalExamEnd: '2029-01-05', holidays: [{ date: '2028-11-09', name: 'Iqbal Day' }],
    });
    c.f28 = r.data.item; c.sem = c.f28?.term?._id;
    const s = await col('semesters').findOne({ semesterId: 'F28' });
    const early = await S('PATCH', `/academic/sessions/${c.f28?._id}`, { finalClassesStart: '2028-10-28' });
    const same = JSON.stringify(await col('semesters').findOne({ semesterId: 'F27' })) === before;
    return [r.status === 201 && ymd(s.classesStart) === '2028-09-04' && ymd(s.finalClassesStart) === '2028-11-06' && ymd(s.midtermExamStart) === '2028-10-23' && s.holidays.length === 1 && early.status === 400 && early.data.code === 'SECOND_HALF_TOO_EARLY' && same && !!old,
      `create ${r.status}, classes ${ymd(s.classesStart)}, mids ${ymd(s.midtermExamStart)}→${ymd(s.midtermExamEnd)}, again ${ymd(s.finalClassesStart)}; second half inside the midterms ${early.status} ${early.data.code}; Fall 2027 unchanged ${same}`];
  });

  const offer = async (a, courseId, sem, sectionId) => must(await S('POST', '/academic/offerings', { catalogCourseId: courseId, sessionId: sem.session, semesterId: sem._id, programId: a.p, sectionId, teacherId: a.teacher, status: 'Active' }), 'offering').item._id;
  const section = async (a, sem, n) => must(await S('POST', '/academic/sections', { name: `${n}-${tag}`, programId: a.p, sessionId: sem.session, semesterId: sem._id, semesterNumber: 1, shift: 'Regular' }), 'section').item._id;
  const student = async (a, sectionId, who, session) => {
    const u = must(await S('POST', '/academic/users', { firstName: 'Cal', lastName: who, password: PASSWORD, role: 'Student', mustChangePassword: false, programId: a.p, sectionId, admissionSessionId: session }), 'student').user;
    return { _id: String(u._id), tok: await login(u.email) };
  };
  const place = (offeringId, day, slotKey, roomId) => S('POST', '/timetable/schedule', { offeringId, day, slotKey, roomId });
  const publish = async (sem) => must(await S('POST', '/timetable/publish', { semesterId: sem }), 'publish');

  await check('schedule: publishing the weekly slots gives every course 14 dated classes: 7 from the class start date, none in the midterm period, 7 from the second start; the holiday on a class day needs a makeup', async () => {
    const sem = { _id: c.sem, session: c.f28._id };
    c.cs.sec = await section(c.cs, sem, 'CS'); c.bus.sec = await section(c.bus, sem, 'BU');
    c.cs.off = []; for (const x of c.cs.courses) c.cs.off.push(await offer(c.cs, x, sem, c.cs.sec));
    c.bus.off = [await offer(c.bus, c.bus.courses[0], sem, c.bus.sec)];
    c.cs.stu = await student(c.cs, c.cs.sec, 'Studentcs', c.f28._id); c.bus.stu = await student(c.bus, c.bus.sec, 'Studentbu', c.f28._id);
    const placed = [await place(c.cs.off[0], 1, 'R1', c.rooms[0]), await place(c.cs.off[1], 4, 'R1', c.rooms[0]), await place(c.bus.off[0], 1, 'R1', c.rooms[1])];
    await publish(c.sem);
    const plan = (await call('GET', `/timetable/class-plan/${c.cs.off[0]}`, c.cs.tok)).data;
    const thu = (await call('GET', `/timetable/class-plan/${c.cs.off[1]}`, c.cs.tok)).data;
    const d = (plan.classes || []).map((x) => x.date);
    const lost = (thu.classes || []).filter((x) => x.state === 'Holiday');
    return [placed.every((x) => x.status === 201) && d.length === 14 && d[0] === '2028-09-04' && d[6] === '2028-10-16' && d[7] === '2028-11-06' && d[13] === '2028-12-18' && d.every((x) => weekday(x) === 1 && (x < '2028-10-23' || x > '2028-10-31'))
      && lost.length === 1 && lost[0].date === '2028-11-09' && lost[0].makeup === 'Makeup Required' && thu.summary.total === 14 && thu.summary.cancelled === 1,
    `placed ${placed.map((x) => x.status)}, Monday: 1=${d[0]} 7=${d[6]} 8=${d[7]} 14=${d[13]}; Thursday holiday ${lost[0]?.date} "${lost[0]?.reason}" ${lost[0]?.makeup}`];
  });

  await check('midterms: the published schedule moves the exam period, reaches students and teachers (also when it is changed), and the last seven classes stay after it', async () => {
    const mk = await S('POST', '/exam-schedules', { sessionId: c.f28._id, type: 'Midterm', title: `Mids ${tag}`, startDate: '2028-10-24', endDate: '2028-11-01', scope: { level: 'university' } });
    await S('POST', `/exam-schedules/${mk.data.item?._id}/publish`);
    const told = await Promise.all([bell(c.cs.stu._id, /Midterm exams: Mids/), bell(c.cs.teacher, /Midterm exams: Mids/)]);
    const move = await S('PATCH', `/exam-schedules/${mk.data.item?._id}`, { endDate: '2028-11-03' });
    const again = await Promise.all([bell(c.cs.stu._id, /Midterm exams changed/), bell(c.cs.teacher, /Midterm exams changed/)]);
    const plan = (await call('GET', `/timetable/class-plan/${c.cs.off[0]}`, c.cs.stu.tok)).data;
    const inside = (plan.classes || []).filter((x) => x.date >= '2028-10-24' && x.date <= '2028-11-03').length;
    const cal = await titles(c.cs.stu.tok, '2028-10-01', '2028-11-30', 'Midterm Exam');
    return [mk.status === 201 && told.every((n) => n === 1) && move.status === 200 && again.every((n) => n === 1) && plan.plan.midterm.end === '2028-11-03' && inside === 0 && plan.classes.length === 14 && cal.length === 1,
      `publish told student/teacher ${told}, change told ${again}, period ${plan.plan.midterm.start}→${plan.plan.midterm.end}, classes inside ${inside}, total ${plan.classes.length}, calendar entries ${cal.length}`];
  });

  // ───── 2. Holiday announced later, office cancellation, makeups
  await check('scope: an event or exam schedule that names a faculty without a level is refused (400), never shown to the whole university', async () => {
    const scope = { facultyId: c.cs.f };
    const ev = await S('POST', '/calendar/events', { title: `No level ${tag}`, type: 'Event', startDate: '2028-10-06', scope });
    const ex = await S('POST', '/exam-schedules', { sessionId: c.f28._id, type: 'Midterm', title: `No level ${tag}`, startDate: '2028-10-24', endDate: '2028-11-01', scope });
    const all = await S('POST', '/calendar/events', { title: `For all ${tag}`, type: 'Event', startDate: '2028-10-06', scope: { level: 'university' } });
    const seen = (await titles(c.bus.stu.tok, '2028-10-06', '2028-10-06')).map((e) => e.title);
    await S('DELETE', `/calendar/events/${all.data.item?._id}`);
    return [ev.status === 400 && ex.status === 400 && all.status === 201 && seen.includes(`For all ${tag}`) && !seen.includes(`No level ${tag}`), `event ${ev.status}, exam schedule ${ex.status}, level university ${all.status}`];
  });

  await check('holiday: announcing one cancels the classes of that day for everybody, tells them, shows on every calendar and dashboard and asks for makeups; taking it back restores them', async () => {
    const monday = '2028-09-11';
    const bad = await S('POST', '/calendar/events', { title: 'Half holiday', type: 'Holiday', audience: 'Students', startDate: monday });
    const h = await S('POST', '/calendar/events', { title: 'Eid', type: 'Holiday', startDate: monday, endDate: monday });
    const plans = await Promise.all([[c.cs.off[0], c.cs.tok], [c.bus.off[0], c.bus.tok]].map(async ([o, k]) => (await call('GET', `/timetable/class-plan/${o}`, k)).data));
    const second = plans.map((p) => p.classes[1]);
    const told = await Promise.all([c.cs.stu._id, c.cs.teacher, c.bus.stu._id, c.bus.teacher].map((x) => bell(x, /Class cancelled|Classes cancelled/)));
    const [sc, tc, ac] = await Promise.all([c.cs.stu.tok, c.cs.tok, c.super].map((k) => titles(k, monday, monday)));
    const dash = (await call('GET', '/dashboard/student', c.cs.stu.tok)).data;
    const tdash = (await call('GET', '/dashboard/teacher', c.cs.tok)).data;
    const need = (await S('GET', `/makeup/missed?semesterId=${c.sem}`)).data;
    const back = await S('DELETE', `/calendar/events/${h.data.item?._id}`);
    const after = (await call('GET', `/timetable/class-plan/${c.cs.off[0]}`, c.cs.tok)).data.classes[1];
    const toldBack = await bell(c.cs.stu._id, /held as usual/);
    const h2 = await S('POST', '/calendar/events', { title: 'Eid', type: 'Holiday', startDate: monday, endDate: monday });
    c.holiday = h2.data.item?._id;
    const has = (list, type) => list.some((e) => e.type === type);
    return [bad.status === 400 && h.status === 201 && h.data.classes.cancelled === 2 && second.every((x) => x.state === 'Holiday' && x.reason === 'Eid' && x.makeup === 'Makeup Required') && told.every((n) => n >= 1)
      && has(sc, 'Holiday') && has(sc, 'Cancelled Class') && !has(sc, 'Class') && has(tc, 'Cancelled Class') && has(ac, 'Cancelled Class') && sc.filter((e) => e.type === 'Holiday').length === 1
      && dash.cancelledClasses?.some((x) => x.date === monday) && tdash.cancelledClasses?.some((x) => x.date === monday) && need.counts?.required === 3
      && back.data.classes.restored === 2 && after.state === 'Scheduled' && toldBack === 1 && h2.data.classes.cancelled === 2,
    `for students only ${bad.status}; ${h.data.classes?.cancelled} cancelled, told ${told}, student calendar [${sc.map((e) => e.type)}], office [${ac.map((e) => e.title)}], dashboards ${dash.cancelledClasses?.length}/${tdash.cancelledClasses?.length}, need makeup ${need.counts?.required}; removed: ${back.data.classes?.restored} restored (${after.state}), announced again ${h2.data.classes?.cancelled}`];
  });

  await check('cancel one class: the office cancels a class with a reason; the same class twice, a date without a class and a missing reason are refused; a teacher cannot do it; it can be restored', async () => {
    const date = '2028-09-18';
    const b = (x) => ({ offeringId: c.cs.off[0], date, reason: 'Teacher on duty leave', ...x });
    const [tch, noReason, wrong] = [await call('POST', '/makeup/missed', c.cs.tok, b()), await S('POST', '/makeup/missed', b({ reason: '' })), await S('POST', '/makeup/missed', b({ date: '2028-09-19' }))];
    const one = await S('POST', '/makeup/missed', b());
    const two = await S('POST', '/makeup/missed', b());
    const undo = await S('POST', `/makeup/missed/${one.data.item?._id}/restore`);
    const again = await S('POST', '/makeup/missed', b());
    c.missed = again.data.item;
    const holidayRow = (await S('GET', `/makeup/missed?semesterId=${c.sem}&search=${encodeURIComponent('Eid')}`)).data;
    const hol = (await S('GET', `/makeup/missed?semesterId=${c.sem}`)).data.items.find((x) => x.kind === 'Holiday');
    const undoHoliday = await S('POST', `/makeup/missed/${hol?._id}/restore`);
    return [tch.status === 403 && noReason.status === 400 && wrong.status === 400 && one.status === 201 && one.data.item.number === 3 && one.data.item.status === 'Makeup Required' && two.status === 409 && undo.status === 200 && again.status === 201 && undoHoliday.status === 409 && holidayRow !== undefined,
      `teacher ${tch.status}, no reason ${noReason.status}, no class that day ${wrong.status}, cancel ${one.status} (class ${one.data.item?.number}), twice ${two.status}, restore ${undo.status}, again ${again.status}, restore a holiday ${undoHoliday.status}`];
  });

  await check('makeup: the list shows teacher, course, faculty, program, section, original date, reason and status; teacher, section and room clashes are refused; the booked class appears for teacher and students and frees nothing twice', async () => {
    const id = c.missed._id;
    must(await S('POST', `/academic/sessions/${c.f28._id}/status`, { action: 'activate' }), 'activate'); // "My timetable" shows the running term
    const row = (await S('GET', `/makeup/missed?semesterId=${c.sem}&facultyId=${c.cs.f}`)).data.items.find((x) => x._id === id) || {};
    const complete = row.teacher?._id && row.course?.code && row.faculty && row.department && row.program?.code && row.semesterNumber === 1 && row.sections?.length === 1 && row.date === '2028-09-18' && row.reason && row.status === 'Makeup Required';
    const want = (x) => ({ date: '2028-09-14', startMin: 540, endMin: 720, roomId: c.rooms[2], ...x });
    const busyTeacher = await S('POST', `/makeup/missed/${id}/schedule`, want()); // Thursday 9–12 the same teacher and section have the other course
    const busyRoom = await S('POST', `/makeup/missed/${id}/schedule`, want({ date: '2028-09-25', roomId: c.rooms[1], startMin: 540, endMin: 720 }));
    const onHoliday = await S('POST', `/makeup/missed/${id}/schedule`, want({ date: '2028-09-11' }));
    const asked = await S('POST', `/makeup/missed/${id}/check`, { date: '2028-09-20', startMin: 540, endMin: 720 });
    const [a, b] = await Promise.all([1, 2].map(() => S('POST', `/makeup/missed/${id}/schedule`, want({ date: '2028-09-20' }))));
    const ok = [a, b].filter((r) => r.status === 201);
    c.session = ok[0]?.data.item?.makeup?._id;
    const [st, te] = await Promise.all([c.cs.stu.tok, c.cs.tok].map(async (k) => (await call('GET', '/timetable/my', k)).data));
    const cal = await Promise.all([c.cs.stu.tok, c.cs.tok].map((k) => titles(k, '2028-09-20', '2028-09-20', 'Makeup Class')));
    const other = await titles(c.bus.stu.tok, '2028-09-20', '2028-09-20', 'Makeup Class');
    const told = await Promise.all([bell(c.cs.stu._id, /Makeup class scheduled/), bell(c.cs.teacher, /Makeup class scheduled/), bell(c.bus.stu._id, /Makeup class scheduled/)]);
    const types = (r) => (r.data.sessions?.[0]?.problems || []).map((p) => p.type).join('+');
    return [complete && busyTeacher.status === 409 && busyRoom.status === 409 && /room/i.test(JSON.stringify(busyRoom.data)) && onHoliday.status === 409 && asked.data.ok && asked.data.session.roomId && ok.length === 1 && [a.status, b.status].includes(409)
      && [st, te].every((x) => x.makeup?.some((m) => String(m._id) === String(c.session))) && cal.every((l) => l.length === 1) && other.length === 0 && told.join() === '1,1,0',
    `row complete ${!!complete}; busy teacher ${busyTeacher.status} (${types(busyTeacher)}), busy room ${busyRoom.status} (${types(busyRoom)}), holiday ${onHoliday.status}; booked twice at once ${a.status}/${b.status}; timetables ${[st, te].map((x) => x.makeup?.length)}, calendars ${cal.map((l) => l.length)}, other class ${other.length}; told ${told}`];
  });

  await check('makeup cancelled: the missed class needs a makeup again; the holiday of a booked makeup day cancels that makeup too', async () => {
    const cancel = await S('POST', `/makeup/sessions/${c.session}/cancel`, { reason: 'Room closed' });
    const state1 = (await col('missedclasses').findOne({ _id: oid(c.missed._id) })).status;
    const again = await S('POST', `/makeup/missed/${c.missed._id}/schedule`, { date: '2028-09-27', startMin: 540, endMin: 720, roomId: c.rooms[2] });
    const h = await S('POST', '/calendar/events', { title: 'Sudden holiday', type: 'Holiday', startDate: '2028-09-27' });
    const state2 = (await col('missedclasses').findOne({ _id: oid(c.missed._id) })).status;
    await S('DELETE', `/calendar/events/${h.data.item?._id}`);
    const third = await S('POST', `/makeup/missed/${c.missed._id}/schedule`, { date: '2028-09-20', startMin: 540, endMin: 720, roomId: c.rooms[2] });
    c.session = third.data.item?.makeup?._id;
    return [cancel.status === 200 && state1 === 'Makeup Required' && again.status === 201 && h.data.classes.makeupsCancelled === 1 && state2 === 'Makeup Required' && third.status === 201,
      `cancel ${cancel.status} → ${state1}; new ${again.status}, holiday on it cancels ${h.data.classes?.makeupsCancelled} → ${state2}; third ${third.status}`];
  });

  // ───── 3. A running term: 8 of 14
  await check('tracking: only held regular classes count; 5 held, 1 cancelled with its makeup completed is "5 of 14 (35.71%)" with 1 completed makeup and still 14 planned; admin, teacher and student see the same', async () => {
    const start = shift(today, -42);
    const s = must(await S('POST', '/academic/sessions', { season: 'Spring', year: 2027, startDate: start, endDate: shift(start, 200), classesStart: start, status: 'Active' }), 'running term').item;
    const sem = { _id: s.term._id, session: s._id };
    const sec = await section(c.cs, sem, 'RUN');
    const off = await offer(c.cs, c.cs.courses[0], sem, sec);
    const stu = await student(c.cs, sec, 'Running', s._id);
    let day = weekday(shift(today, -1)); if (day === 0 || day === 6) day = 5; // a regular weekday
    must(await place(off, day, 'R2', c.rooms[2]), 'slot');
    await publish(sem._id);
    const past = (await call('GET', `/timetable/class-plan/${off}`, c.cs.tok)).data.classes.filter((x) => x.date < today).map((x) => x.date);
    const held = [];
    for (const date of past.slice(1, 6)) held.push((await call('PUT', '/class-attendance/sheet', c.cs.tok, { offeringId: off, date, submit: true, records: [{ studentId: stu._id, status: 'Present' }] })).status);
    const onHeld = await S('POST', '/makeup/missed', { offeringId: off, date: past[1], reason: 'already held' });
    const miss = await S('POST', '/makeup/missed', { offeringId: off, date: past[0], reason: 'Teacher was ill' });
    const closed = await call('PUT', '/class-attendance/sheet', c.cs.tok, { offeringId: off, date: past[0], submit: true, records: [{ studentId: stu._id, status: 'Present' }] });
    // The makeup is booked, then held today (its date is moved to today in the database so the test needs no waiting).
    let on = shift(today, 1); while ([0, day].includes(weekday(on))) on = shift(on, 1);
    const book = await S('POST', `/makeup/missed/${miss.data.item?._id}/schedule`, { date: on, startMin: 930, endMin: 1050, roomId: c.rooms[2] });
    const sid = book.data.item?.makeup?._id;
    const mid = (await call('GET', `/timetable/class-plan/${off}`, c.cs.tok)).data.summary;
    await col('makeupsessions').updateOne({ _id: oid(sid) }, { $set: { date: new Date(`${today}T00:00:00Z`) } });
    const att = await call('PUT', `/makeup/sessions/${sid}/attendance`, c.cs.tok, { records: [{ studentId: stu._id, status: 'Present' }] });
    const done = await call('POST', `/makeup/sessions/${sid}/complete`, c.cs.tok, { topicIds: [] });
    const sums = [];
    for (const k of [c.super, c.cs.tok, stu.tok]) sums.push((await call('GET', `/timetable/progress?semesterId=${sem._id}`, k)).data.items?.find((x) => String(x.offeringId) === String(off))?.summary);
    const x = sums[0] || {};
    c.run = { off, stu, sem };
    return [past.length === 6 && held.every((h) => h === 200) && onHeld.status === 409 && miss.status === 201 && closed.status === 409 && book.status === 201 && mid.makeup.scheduled === 1 && att.status === 200 && done.status === 200
      && x.total === 14 && x.completed === 5 && x.cancelled === 1 && x.pending === 8 && x.percent === 35.71 && x.makeup.completed === 1 && x.makeup.required === 0 && x.fulfilled === 6 && new Set(sums.map((v) => JSON.stringify(v))).size === 1,
    `held ${held}, cancel a held class ${onHeld.status}, register of the cancelled class ${closed.status}, makeup ${book.status}/${att.status}/${done.status}; ${x.completed} of ${x.total} (${x.percent}%), cancelled ${x.cancelled}, pending ${x.pending}, makeup completed ${x.makeup?.completed}, covered ${x.fulfilled}; same for all ${new Set(sums.map((v) => JSON.stringify(v))).size === 1}`];
  });

  // ───── 4. Accounts and permissions
  const admin = async (who, body) => {
    const r = await S('POST', '/academic/users', { name: `Cal ${who}`, email: `cal-${who}-${stamp}@feham.test`, password: PASSWORD, role: 'Admin', mustChangePassword: false, ...body });
    return { status: r.status, error: r.data.error, user: r.data.user, tok: r.status === 201 ? await login(`cal-${who}-${stamp}@feham.test`) : null };
  };
  await check('admin accounts: only the Super Admin makes them; a Dean needs a faculty; username, employee ID, designation and phone are saved and unique; permissions outside the type are dropped; nobody can sign up', async () => {
    const cat = (await S('GET', '/academic/permissions-catalog')).data;
    const none = await admin('nofac', { adminType: 'FacultyDean' });
    c.dean = await admin('dean', { adminType: 'FacultyDean', facultyId: c.cs.f, username: `dean.${tag}`, employeeId: `E-${tag}`, designation: 'Dean', phone: '+92 300 1234567', permissions: [...cat.presets.FacultyDean, 'admin.syllabus.manage', 'admin.makeup.schedule', 'admin.calendar.manage', 'admin.users.create', 'admin.settings.edit', 'exam.results.publish'] });
    const dup = await admin('dean2', { adminType: 'FacultyDean', facultyId: c.cs.f, username: `DEAN.${tag}` });
    c.affairs = await admin('affairs', { adminType: 'SubAdmin', subAdminOffice: 'Student Affairs', permissions: ['student_affairs.applications.view', 'admin.students.view'] });
    const doc = await User.findById(c.dean.user?._id).lean();
    const byDean = await call('POST', '/academic/users', c.dean.tok, { name: 'X', email: `x-${stamp}@feham.test`, role: 'Admin', adminType: 'SubAdmin', password: PASSWORD });
    const byStudent = await call('POST', '/academic/users', c.cs.stu.tok, { name: 'X', role: 'Admin' });
    const signup = await call('POST', '/auth/register', null, { name: 'X', email: `y-${stamp}@feham.test`, password: PASSWORD, role: 'Admin' });
    const dropped = ['admin.users.create', 'admin.settings.edit', 'exam.results.publish'].filter((p) => doc.permissions.includes(p));
    return [none.status === 400 && c.dean.status === 201 && dup.status >= 400 && /username/i.test(dup.error) && c.affairs.status === 201 && doc.username === `dean.${tag}` && doc.employeeId === `E-${tag}` && doc.designation === 'Dean' && doc.contact?.phone && !dropped.length && cat.matrix?.length > 10
      && byDean.status === 403 && byStudent.status === 403 && signup.status >= 400,
    `without faculty ${none.status}, dean ${c.dean.status}, same username ${dup.status} "${dup.error}", affairs ${c.affairs.status}, kept outside permissions ${dropped.length}; created by dean ${byDean.status}, by student ${byStudent.status}, sign-up ${signup.status}; matrix rows ${cat.matrix?.length}`];
  });

  await check('dean: every list holds only the own faculty (departments, programs, courses, offerings, students, teachers, users, timetable, progress, missed classes)', async () => {
    const D = async (p) => (await call('GET', p, c.dean.tok)).data;
    const names = async (p, key = 'items') => { const d = await D(p); return JSON.stringify(d[key] ?? d); };
    const lists = Object.fromEntries(await inBatches(Object.entries({
      faculties: ['/academic/faculties'], departments: ['/academic/departments'], programs: ['/academic/programs'], courses: ['/academic/courses'],
      offerings: ['/academic/offerings'], students: ['/academic/users?role=Student', 'users'], teachers: ['/academic/users?role=Teacher', 'users'], lookups: ['/academic/lookups', 'x'],
      facultyPage: ['/admin/faculty', 'x'], studentPage: ['/admin/students', 'x'], schedule: [`/timetable/schedule?semesterId=${c.sem}`], progress: [`/timetable/progress?semesterId=${c.sem}`], missed: [`/makeup/missed?semesterId=${c.sem}`],
      attendance: ['/class-attendance/report?view=subject', 'x'], dashboard: ['/dashboard/admin', 'x'], outlines: ['/syllabus/progress', 'x'], stats: ['/admin/stats', 'x'], extras: ['/admin/dashboard-extras', 'x'],
      records: ['/records', 'x'], reports: ['/reports/teachers', 'x'], reportStudents: ['/reports/students', 'x'], reportFilters: ['/reports/filters', 'x'], watch: ['/watch/admin', 'x'], merged: ['/merged-classes', 'x'], teacherAttendance: ['/teacher-attendance', 'x'], specialties: ['/admin/teachers', 'x'],
    }), async ([k, a]) => [k, await names(...a)]));
    const foreign = [String(c.bus.f), String(c.bus.d), String(c.bus.p), ...c.bus.courses.map(String), String(c.bus.off[0]), c.bus.stu._id, c.bus.teacher, `BU${tag}`];
    const leaks = Object.entries(lists).filter(([, v]) => foreign.some((x) => v.includes(x))).map(([k]) => k);
    const empty = ['faculties', 'departments', 'programs', 'courses', 'offerings', 'students', 'teachers', 'schedule', 'progress', 'missed'].filter((k) => !lists[k].includes(tag) && !lists[k].includes('Cal'));
    const uni = (await D('/dashboard/admin')).university;
    return [!leaks.length && !empty.length && uni?.faculties === 1 && uni.departments === 1, `leaks: ${leaks.join(', ') || 'none'}; empty: ${empty.join(', ') || 'none'}; dashboard ${uni?.faculties} faculty, ${uni?.departments} department, ${uni?.students} students`];
  });

  await check('timetable: the teacher list of a course can hold only teachers of its department; the server refuses the others', async () => {
    const [look, sheet, list] = await Promise.all([S('GET', '/academic/lookups'), S('GET', `/timetable/sheet?semesterId=${c.sem}&programId=${c.bus.p}`), S('GET', `/timetable/offerings?semesterId=${c.sem}&sectionId=${c.bus.sec}`)]);
    const of = (id) => (look.data.teachers || []).find((x) => String(x._id) === String(id));
    const rows = (sheet.data.semesters || []).flatMap((x) => x.rows || []);
    const refused = await S('POST', '/academic/allocations', { offeringId: c.bus.off[0], teacherId: c.cs.teacher });
    const deps = [...new Set([...rows, ...(list.data.items || [])].map((r) => String(r.course.departmentId)))];
    return [of(c.cs.teacher)?.departmentIds?.join() === String(c.cs.d) && of(c.bus.teacher)?.departmentIds?.join() === String(c.bus.d) && rows.length > 0 && list.data.items?.length > 0 && deps.join() === String(c.bus.d) && [400, 409].includes(refused.status),
      `departments per teacher ${of(c.cs.teacher)?.departmentIds?.length}/${of(c.bus.teacher)?.departmentIds?.length}, sheet rows ${rows.length}, offerings ${list.data.items?.length}, other department's teacher ${refused.status}`];
  });

  await check('dean: another faculty\'s record is refused by its address or by a query (403/404), and so is everything outside the permissions', async () => {
    const B = c.bus;
    const other = (await S('GET', `/makeup/missed?semesterId=${c.sem}&facultyId=${B.f}`)).data.items?.[0];
    const tries = [
      ['GET', `/academic/courses/${B.courses[0]}`], ['GET', `/academic/courses/${B.courses[0]}/syllabus`], ['PUT', `/academic/courses/${B.courses[0]}/syllabus`, { chapters: [] }],
      ['GET', `/academic/courses?departmentId=${B.d}`], ['GET', `/academic/programs?facultyId=${B.f}`], ['GET', `/academic/curriculum?programId=${B.p}`], ['GET', `/academic/users?departmentId=${B.d}`],
      ['GET', `/timetable/class-plan/${B.off[0]}`], ['GET', `/timetable/schedule?sectionId=${B.sec}`], ['GET', `/timetable/sheet?programId=${B.p}`], ['GET', `/timetable/progress?facultyId=${B.f}`],
      ['GET', `/class-attendance/sheet?offeringId=${B.off[0]}`], ['GET', `/class-attendance/offerings/${B.off[0]}/summary`], ['GET', `/makeup/missed?facultyId=${B.f}`], ['POST', `/makeup/missed/${other?._id}/schedule`, { date: '2028-09-20', startMin: 540, endMin: 720, roomId: c.rooms[1] }],
      ['POST', '/teacher-assignments', { semesterId: c.sem, sectionId: B.sec, catalogCourseId: B.courses[0], teacherId: c.cs.teacher }], ['GET', `/syllabus/offerings/${B.off[0]}`],
      ['POST', '/calendar/events', { title: 'BU event', type: 'Event', startDate: '2028-09-20', scope: { level: 'faculty', facultyId: B.f } }], ['POST', '/calendar/events', { title: 'Uni event', type: 'Event', startDate: '2028-09-20' }],
      ['POST', '/calendar/events', { title: 'My holiday', type: 'Holiday', startDate: '2028-09-20', scope: { level: 'faculty', facultyId: c.cs.f } }], ['DELETE', `/calendar/events/${c.holiday}`],
    ];
    const outside = [['GET', '/settings'], ['GET', '/audit-logs'], ['GET', '/admissions'], ['POST', '/academic/sessions', { season: 'Fall', year: 2030 }], ['PATCH', `/academic/sessions/${c.f28._id}`, { status: 'Completed' }], ['DELETE', `/academic/courses/${c.cs.courses[0]}`], ['POST', '/timetable/publish', { semesterId: c.sem }], ['POST', '/academic/faculties', { name: 'X', code: 'X' }], ['POST', '/exam-schedules', {}]];
    const got = await inBatches([...tries, ...outside], async ([m, p, b]) => [`${m} ${p.replace(/[0-9a-f]{24}/g, ':id')}`, (await call(m, p, c.dean.tok, b)).status]);
    // A wrong address in this list would also answer 404: only a few record addresses may.
    const open = got.filter(([p, s]) => ![403, 400].includes(s) && !(s === 404 && /:id/.test(p)));
    const bad400 = got.filter(([, s]) => s === 400).map(([p]) => p);
    return [!!other && !open.length && bad400.length <= 1, `${got.length} requests, let through: ${open.map((x) => x.join(' ')).join('; ') || 'none'}; answered 400: ${bad400.join('; ') || 'none'}`];
  });

  await check('dean: works inside the own faculty: opens and edits a course outline, books a makeup, adds a faculty event that only that faculty sees', async () => {
    const out = await call('GET', `/academic/courses/${c.cs.courses[0]}/syllabus`, c.dean.tok);
    const flat = JSON.stringify(out.data);
    const save = await call('PUT', `/academic/courses/${c.cs.courses[0]}/syllabus`, c.dean.tok, { assessmentCriteria: 'Mids 25, Final 50, Quizzes 25', chapters: [{ title: 'Basics', topics: [{ title: 'Variables', week: 1 }] }] });
    const now = await col('catalogcourses').findOne({ _id: oid(c.cs.courses[0]) });
    const plan = (await call('GET', `/timetable/class-plan/${c.cs.off[1]}`, c.dean.tok));
    const need = (await call('GET', `/makeup/missed?semesterId=${c.sem}&status=${encodeURIComponent('Makeup Required')}`, c.dean.tok)).data.items?.[0];
    const book = await call('POST', `/makeup/missed/${need?._id}/schedule`, c.dean.tok, { date: '2028-10-04', startMin: 540, endMin: 720, roomId: c.rooms[0] });
    const ev = await call('POST', '/calendar/events', c.dean.tok, { title: `Seminar ${tag}`, type: 'Event', startDate: '2028-10-05', startTime: '10:00', endTime: '11:00', scope: { level: 'faculty', facultyId: c.cs.f }, notify: true });
    const sees = async (k) => (await titles(k, '2028-10-05', '2028-10-05')).filter((e) => e.title === `Seminar ${tag}`).length;
    const who = await Promise.all([c.cs.stu.tok, c.cs.tok, c.dean.tok, c.super, c.bus.stu.tok, c.bus.tok].map(sees));
    const told = await Promise.all([bell(c.cs.stu._id, /Seminar/), bell(c.bus.stu._id, /Seminar/)]);
    return [out.status === 200 && /Objectives of CS1/.test(flat) && /Book A/.test(flat) && /Midterm 30/.test(flat) && save.status === 200 && now.assessmentCriteria.startsWith('Mids 25') && now.syllabus.chapters.length === 1 && plan.status === 200 && book.status === 201 && ev.status === 201 && who.join() === '1,1,1,1,0,0' && told.join() === '1,0',
      `outline ${out.status}, edit ${save.status}, class plan ${plan.status}, makeup ${book.status}, event ${ev.status}${ev.data.error ? ` ${ev.data.error}` : ''} seen by [student, teacher, dean, super | other student, other teacher] ${who}, told ${told}`];
  });

  await check('student affairs officer: the account opens its own modules only; a changed permission counts at once; a deactivated account is out', async () => {
    const A = (m, p, b) => call(m, p, c.affairs.tok, b);
    const [apps, students, me] = [await A('GET', '/applications/office'), await A('GET', '/admin/students'), await A('GET', '/auth/me')];
    const closed = await inBatches(['/academic/courses', '/academic/sessions', '/academic/offerings', '/admin/faculty', '/makeup/missed', '/makeup/requests', '/timetable/schedule', '/timetable/progress', '/settings', '/audit-logs', '/admissions', '/class-attendance/report', '/academic/reports/attendance-shortage'], async (p) => [p, (await A('GET', p)).status]);
    const wr = [(await A('POST', '/calendar/events', { title: 'x', startDate: today })).status, (await A('POST', '/makeup/missed', { offeringId: c.cs.off[0], date: '2028-10-02', reason: 'abc' })).status, (await A('PATCH', `/academic/users/${c.affairs.user._id}`, { permissions: ['admin.settings.edit'] })).status];
    await S('PATCH', `/academic/users/${c.affairs.user._id}`, { permissions: ['admin.courses.view'] });
    const swapped = [(await A('GET', '/academic/courses')).status, (await A('GET', '/admin/students')).status];
    await S('PATCH', `/academic/users/${c.affairs.user._id}/status`, { status: 'Inactive' });
    const out = (await A('GET', '/academic/courses')).status;
    const open = closed.filter(([, s]) => s !== 403);
    return [apps.status === 200 && students.status === 200 && me.status === 200 && !open.length && wr.every((s) => s === 403) && swapped.join() === '200,403' && [401, 403].includes(out),
      `applications ${apps.status}, students ${students.status}; open by mistake: ${open.map((x) => x.join(' ')).join('; ') || 'none'}; writes ${wr}; permission swapped ${swapped}; deactivated ${out}`];
  });

  await check('own data only: a student and a teacher cannot open another class\'s plan, cancel or book classes, or see missed classes that are not theirs', async () => {
    const [p1, p2] = [await call('GET', `/timetable/class-plan/${c.cs.off[0]}`, c.bus.stu.tok), await call('GET', `/timetable/class-plan/${c.cs.off[0]}`, c.bus.tok)];
    const mine = (await call('GET', `/makeup/missed?semesterId=${c.sem}`, c.bus.tok)).data.items || [];
    const stu = await call('GET', '/makeup/missed', c.cs.stu.tok);
    const book = await call('POST', `/makeup/missed/${c.missed._id}/schedule`, c.cs.tok, { date: '2028-10-05', startMin: 540, endMin: 720, roomId: c.rooms[0] });
    const prog = (await call('GET', `/timetable/progress?semesterId=${c.sem}`, c.bus.stu.tok)).data.items || [];
    return [[403, 404].includes(p1.status) && p2.status === 404 && mine.length === 1 && mine[0].teacher._id === c.bus.teacher && stu.status === 403 && book.status === 403 && prog.length >= 1 && prog.every((x) => String(x.offeringId) !== String(c.cs.off[0])),
      `other student's plan ${p1.status}, other teacher ${p2.status}, teacher's own missed ${mine.length}, student list ${stu.status}, teacher books ${book.status}, own progress ${prog.length}`];
  });
}

(async () => {
  const env = process.env.MONGODB_URI;
  if (!env || process.env.NODE_ENV === 'production') { console.error('MONGODB_URI is missing, or this is production: refused'); process.exit(1); }
  const main = decodeURIComponent(URI_RE.exec(env)?.[2] || '') || 'test';
  if (main === VERIFY_DB || !/verify/.test(VERIFY_DB)) { console.error('Refusing to use the main database'); process.exit(1); }
  const m = URI_RE.exec(await resolveMongoUri(env));
  const uri = `${m[1]}/${encodeURIComponent(VERIFY_DB)}${m[3] || ''}`;
  console.log(`Feham calendar verification — database "${VERIFY_DB}" ("${main}" is not touched), test server on port ${PORT}\n`);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000, family: 4, autoIndex: false });
  const drop = async () => {
    if (mongoose.connection.db.databaseName !== VERIFY_DB) throw new Error('wrong database');
    try { await mongoose.connection.db.dropDatabase(); } catch { for (const x of await mongoose.connection.db.listCollections().toArray()) await mongoose.connection.db.dropCollection(x.name); }
  };
  await drop();
  await new Promise((r) => setTimeout(r, 3000)); // Atlas finishes the drop in the background
  let log = '';
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: SERVER_DIR, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, MONGODB_URI: uri, PORT, NODE_ENV: 'development', MEDIA_STORAGE: 'local', EMAIL_ENABLED: 'false', SMTP_HOST: '', ALLOW_SELF_REGISTRATION: 'false', AUTH_RATE_LIMIT_MAX: '1000' },
  });
  child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });
  try {
    for (let i = 0; !/MongoDB connected/.test(log); i += 1) { if (i > 180 || child.exitCode !== null) throw new Error('the test server did not start'); await new Promise((r) => setTimeout(r, 250)); }
    await runChecks();
  } catch (err) {
    results.push({ name: 'setup', result: 'FAIL', detail: err.message }); console.error(err.message);
  } finally {
    const errors = log.split('\n').filter((l) => /error/i.test(l) && !/uri/i.test(l)).slice(-15);
    if (errors.length) console.log(`\nserver log:\n${errors.join('\n').replace(/mongodb(\+srv)?:\/\/\S+/g, '<uri hidden>')}`);
    child.kill();
    if (process.env.VERIFY_KEEP !== '1') await drop().catch(() => {});
    await mongoose.disconnect();
    const failed = results.filter((r) => r.result === 'FAIL').length;
    console.log(`\n${results.length - failed} passed, ${failed} failed (${results.length} checks).`);
    process.exit(failed ? 1 : 0);
  }
})();
