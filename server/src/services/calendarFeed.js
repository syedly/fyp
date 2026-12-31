/**
 * What one person sees on the university calendar:
 *  - the terms and exam periods (termItems);
 *  - office events meant for them: their audience, and events of one faculty, department, program, class or course only
 *    when they belong to it (the Super Admin and office staff see all; a Dean or Coordinator those of their area);
 *  - their own days: weekly classes, cancelled classes, makeup classes, papers and assignment deadlines;
 *  - announcements addressed to them, on the day they were published.
 * Offices get cancelled and makeup classes counted per day instead of one entry per class.
 */
const mongoose = require('mongoose');
const Announcement = require('../models/Announcement');
const Assignment = require('../models/Assignment');
const CalendarEvent = require('../models/CalendarEvent');
const CatalogCourse = require('../models/CatalogCourse');
const ClassSchedule = require('../models/ClassSchedule');
const ClassSection = require('../models/ClassSection');
const Course = require('../models/Course');
const CourseEnrollment = require('../models/CourseEnrollment');
const CourseOffering = require('../models/CourseOffering');
const DegreeProgram = require('../models/DegreeProgram');
const Department = require('../models/Department');
const Exam = require('../models/Exam');
const MakeupSession = require('../models/MakeupSession');
const MergedClass = require('../models/MergedClass');
const MissedClass = require('../models/MissedClass');
const Semester = require('../models/Semester');
const User = require('../models/User');
const { hasPermission } = require('../constants/permissions');
const { audienceOf, visibleFor, hasPublished } = require('./examSchedules');
const { departmentsOf, AUDIENCE_OF_ROLE } = require('./audience');
const { classGroups, notRestored, labelOf } = require('./missedClasses');
const { classDates, termPlan, isoDay, DAY_MS } = require('./termPlan');
const scope = require('./adminScope');

const t = mongoose.trusted;
const ZONE_MS = 5 * 3600000; // Asia/Karachi: UTC+5 all year
const OPEN = ['Planned', 'Active'];
const SCOPE_FIELD = { faculty: 'facultyId', department: 'departmentId', program: 'programId', class: 'sectionId', course: 'courseId' };
const SCOPE_MODEL = { facultyId: () => require('../models/AcademicFaculty'), departmentId: () => Department, programId: () => DegreeProgram, sectionId: () => ClassSection, courseId: () => CatalogCourse };
const SCOPE_KIND = { faculty: 'faculty', department: 'department', program: 'program', class: 'section', course: 'course' };
const SCOPE_POP = [
  { path: 'scope.facultyId', select: 'name' }, { path: 'scope.departmentId', select: 'name' }, { path: 'scope.programId', select: 'name code' },
  { path: 'scope.sectionId', select: 'name programId', populate: { path: 'programId', select: 'code' } }, { path: 'scope.courseId', select: 'code title' },
];
const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
/** Day and time of a moment on the university's clock. */
const localOf = (d) => { const x = new Date(new Date(d).getTime() + ZONE_MS).toISOString(); return { day: x.slice(0, 10), time: x.slice(11, 16) }; };
const idOf = (v) => String(v?._id || v || '');

const own = (o) => ({ description: '', startTime: '', endTime: '', location: '', audience: 'You', editable: false, scope: null, end: o.start, ...o });

/** Which audiences a signed-in user sees. */
function audiencesFor(role) {
  if (role === 'Student') return ['All', 'Students'];
  if (role === 'Teacher') return ['All', 'Teachers'];
  return CalendarEvent.AUDIENCES; // admins and staff see everything
}

/** Whom the event is about, as one line ("" = the whole university). */
function scopeLabel(sc) {
  const x = sc?.level && sc[SCOPE_FIELD[sc.level]];
  if (!x) return '';
  if (sc.level === 'program') return x.code || x.name || '';
  if (sc.level === 'class') return x.name || '';
  if (sc.level === 'course') return `${x.code || ''} ${x.title || ''}`.trim();
  return x.name || '';
}
const levelOf = (e) => e.scope?.level || 'university';

/* ───────── Office events ───────── */

/** Checks a chosen scope: { scope } or { error, code }. A Dean or Coordinator must stay inside their own area. */
async function checkScope(user, raw) {
  const level = raw?.level || 'university';
  if (!CalendarEvent.SCOPE_LEVELS.includes(level)) return { error: 'Choose whom the event is for', code: 'VALIDATION_ERROR' };
  // An id without its level would otherwise go out to the whole university.
  if (raw && !raw.level && Object.values(SCOPE_FIELD).some((field) => raw[field])) return { error: 'Choose whom the event is for: the level is missing', code: 'VALIDATION_ERROR' };
  if (level === 'university') {
    if (scope.isScoped(user)) return { error: 'Choose a faculty, department, program, class or course: university-wide events are made by the university office', code: 'OUT_OF_SCOPE', status: 403 };
    return { scope: { level } };
  }
  const field = SCOPE_FIELD[level];
  const id = raw[field];
  if (!id || !mongoose.isValidObjectId(id)) return { error: `Choose the ${level} this event is for`, code: 'VALIDATION_ERROR' };
  if (!(await SCOPE_MODEL[field]().exists({ _id: id }))) return { error: `That ${level} does not exist`, code: 'NOT_FOUND', status: 404 };
  if (!(await scope.mayUse(user, SCOPE_KIND[level], String(id)))) return { ...scope.OUT_OF_SCOPE, status: 403 };
  return { scope: { level, facultyId: null, departmentId: null, programId: null, sectionId: null, courseId: null, [field]: id } };
}

/** May this admin change the event? University-wide ones belong to the university office. */
async function mayManage(user, event) {
  if (!hasPermission(user, 'admin.calendar.manage')) return false;
  if (!scope.isScoped(user)) return true;
  const level = levelOf(event);
  return level !== 'university' && scope.mayUse(user, SCOPE_KIND[level], idOf(event.scope[SCOPE_FIELD[level]]));
}

/** Where a student or teacher sits: sets of faculty, department, program, section and course ids. */
async function placesOf(user) {
  const isTeacher = user.role === 'Teacher';
  const [places, account, courses] = await Promise.all([
    audienceOf(user),
    User.findById(user._id).select('departmentId').populate('departmentId', 'facultyId').lean(),
    isTeacher
      ? CourseOffering.find({ teacherId: user._id, status: t({ $in: OPEN }) }).distinct('catalogCourseId')
      : CourseEnrollment.find({ studentId: user._id, status: 'Enrolled' }).distinct('offeringId').then((ids) => CourseOffering.find({ _id: t({ $in: ids }) }).distinct('catalogCourseId')),
  ]);
  const set = (k) => new Set(places.map((p) => p[k]).filter(Boolean));
  const out = { facultyId: set('facultyId'), departmentId: set('departmentId'), programId: set('programId'), sectionId: set('sectionId'), courseId: new Set(courses.map(String)) };
  if (account?.departmentId) {
    out.departmentId.add(idOf(account.departmentId));
    out.facultyId.add(String(account.departmentId.facultyId));
  }
  return out;
}

/** Office events of the period that this person may see (scope populated). */
async function officeEvents(user, from, to) {
  const rows = await CalendarEvent.find({ startDate: t({ $lte: to }), endDate: t({ $gte: from }), audience: t({ $in: audiencesFor(user.role) }) }).populate(SCOPE_POP).sort({ startDate: 1 }).lean();
  const special = rows.filter((e) => levelOf(e) !== 'university');
  if (!special.length || (user.role === 'Admin' && !scope.isScoped(user))) return rows;
  const target = (e) => idOf(e.scope[SCOPE_FIELD[levelOf(e)]]);
  let sees;
  if (user.role === 'Admin') {
    const ok = new Map(await Promise.all(special.map(async (e) => [idOf(e), await scope.mayUse(user, SCOPE_KIND[levelOf(e)], target(e))])));
    sees = (e) => ok.get(idOf(e));
  } else {
    const places = await placesOf(user);
    sees = (e) => places[SCOPE_FIELD[levelOf(e)]].has(target(e));
  }
  return rows.filter((e) => levelOf(e) === 'university' || sees(e));
}

/** User ids an event concerns (for its notification). */
async function peopleFor(event) {
  const roles = { All: ['Student', 'Teacher', 'Admin'], Students: ['Student'], Teachers: ['Teacher'], Staff: ['Admin'] }[event.audience] || [];
  const level = levelOf(event);
  if (level === 'university') return User.find({ role: t({ $in: roles }), status: 'Active' }).distinct('_id');
  const id = event.scope[SCOPE_FIELD[level]]?._id || event.scope[SCOPE_FIELD[level]];
  const depts = level === 'faculty' ? await Department.find({ facultyId: id }).distinct('_id') : level === 'department' ? [id] : [];
  const programs = depts.length ? await DegreeProgram.find({ departmentId: t({ $in: depts }) }).distinct('_id') : level === 'program' ? [id] : [];
  const offerings = level === 'course' ? { catalogCourseId: id } : level === 'class' ? { $or: [{ sectionId: id }, { sectionIds: id }] } : { programId: t({ $in: programs }) };
  const out = new Set();
  const add = (list) => list.filter(Boolean).forEach((x) => out.add(String(x)));
  const jobs = [];
  if (roles.includes('Student')) {
    if (level === 'course') jobs.push(CourseOffering.find({ ...offerings, status: t({ $in: OPEN }) }).distinct('_id').then((ids) => CourseEnrollment.find({ offeringId: t({ $in: ids }), status: 'Enrolled' }).distinct('studentId')).then(add));
    else jobs.push(User.find({ role: 'Student', status: 'Active', ...(level === 'class' ? { sectionId: id } : { programId: t({ $in: programs }) }) }).distinct('_id').then(add));
  }
  if (roles.includes('Teacher')) {
    jobs.push(CourseOffering.find({ ...offerings, status: t({ $in: OPEN }) }).distinct('teacherId').then(add));
    if (depts.length) jobs.push(User.find({ role: 'Teacher', status: 'Active', departmentId: t({ $in: depts }) }).distinct('_id').then(add));
  }
  if (roles.includes('Admin')) {
    jobs.push(User.find({ role: 'Admin', status: 'Active', adminType: t({ $in: ['DepartmentCoordinator', 'FacultyDean'] }) }).select('adminType role departmentId facultyId').lean().then(async (list) => {
      const near = await Promise.all(list.map(async (u) => ((await scope.mayUse(await scope.loadScope(u), SCOPE_KIND[level], String(id))) ? u._id : null)));
      add(near);
    }));
  }
  await Promise.all(jobs);
  return [...out];
}

/* ───────── The person's own days ───────── */

async function ownDays(user, from, to) {
  const isTeacher = user.role === 'Teacher';
  const [mine, coTaught, lms] = await Promise.all([
    isTeacher
      ? CourseOffering.find({ teacherId: user._id, status: t({ $in: OPEN }) }).distinct('_id')
      : CourseEnrollment.find({ studentId: user._id, status: 'Enrolled' }).distinct('offeringId'),
    isTeacher ? MergedClass.find({ teacherIds: user._id, status: 'Active' }).distinct('hostOfferingId') : [],
    Course.find(isTeacher ? { teacherId: user._id } : { enrolledStudents: user._id }).select('title').lean(),
  ]);
  const ownIds = [...new Set([...mine, ...coTaught].map(String))];
  const groups = await classGroups(ownIds); // a merged class meets on its host offering
  const ids = [...new Set([...groups.values()].flat())];
  const last = new Date(to.getTime() + DAY_MS - 1);
  const [slots, missed, sessions, papers, work, names] = await Promise.all([
    ClassSchedule.find({ offeringId: t({ $in: ids }), ...ClassSchedule.visible() }).populate('roomId', 'roomNumber').populate('semesterId').lean(),
    MissedClass.find({ offeringId: t({ $in: ids }), status: notRestored(), date: t({ $gte: from, $lte: to }) }).populate('makeupSessionId', 'date startMin').lean(),
    MakeupSession.find({ offeringId: t({ $in: ids }), status: t({ $ne: 'Cancelled' }), date: t({ $gte: from, $lte: to }) }).populate('roomId', 'roomNumber').lean(),
    Exam.find({ offeringId: t({ $in: ownIds }), startsAt: t({ $gte: new Date(from.getTime() - ZONE_MS), $lte: last }) }).select('offeringId type title startsAt endsAt room totalMarks').lean(),
    Assignment.find({ courseId: t({ $in: lms.map((c) => c._id) }), dueAt: t({ $gte: new Date(from.getTime() - ZONE_MS), $lte: last }) }).select('title dueAt courseId targetOfferingIds totalMarks').lean(),
    CourseOffering.find({ _id: t({ $in: ids }) }).select('catalogCourseId teacherId sectionId').populate('catalogCourseId', 'code title').populate('teacherId', 'name').populate('sectionId', 'name').lean(),
  ]);
  const offering = new Map(names.map((o) => [String(o._id), o]));
  // The person's own offering of the class is shown, also when the slot sits on the host.
  const shown = new Map();
  for (const [id, members] of groups) for (const m of members) if (!shown.has(m) || ids.indexOf(m) === -1) shown.set(m, id);
  const o = (id) => offering.get(shown.get(String(id)) || String(id)) || offering.get(String(id));
  const about = (id) => { const x = o(id); return [isTeacher ? x?.sectionId?.name : x?.teacherId?.name].filter(Boolean).join(''); };
  const out = [];
  const lost = new Set(missed.map((m) => `${m.offeringId}|${isoDay(m.date)}`));
  for (const s of slots) {
    if (!s.semesterId || ['Completed', 'Archived'].includes(s.semesterId.status)) continue;
    for (const c of classDates(s.semesterId, s.day)) {
      const day = isoDay(c.date);
      if (c.lost || c.date < from || c.date > to || lost.has(`${s.offeringId}|${day}`)) continue;
      out.push(own({ _id: `class-${s._id}-${c.number}`, source: 'class', type: 'Class', title: labelOf(o(s.offeringId)), start: day, startTime: hhmm(s.startMin), endTime: hhmm(s.endMin), location: s.roomId?.roomNumber || '', description: [`Class ${c.number}`, about(s.offeringId)].filter(Boolean).join(' · ') }));
    }
  }
  for (const m of missed) {
    const next = m.makeupSessionId ? `${m.status}: ${isoDay(m.makeupSessionId.date)} ${hhmm(m.makeupSessionId.startMin)}` : 'A makeup class will be scheduled.';
    out.push(own({ _id: `missed-${m._id}`, source: 'class', type: 'Cancelled Class', title: `Cancelled: ${labelOf(o(m.offeringId))}`, start: isoDay(m.date), startTime: hhmm(m.startMin), endTime: hhmm(m.endMin), description: [`Class ${m.classNumber} is not held: ${m.reason || m.kind}`, next].join(' · ') }));
  }
  for (const m of sessions) out.push(own({ _id: `makeup-${m._id}`, source: 'class', type: 'Makeup Class', title: `Makeup: ${labelOf(o(m.offeringId))}`, start: isoDay(m.date), startTime: hhmm(m.startMin), endTime: hhmm(m.endMin), location: m.roomId?.roomNumber || '', description: [m.status === 'Completed' ? 'Held' : '', about(m.offeringId)].filter(Boolean).join(' · ') }));
  for (const e of papers) {
    const [a, b] = [localOf(e.startsAt), localOf(e.endsAt)];
    out.push(own({ _id: `paper-${e._id}`, source: 'paper', type: ['Midterm', 'Final'].includes(e.type) ? `${e.type} Exam` : 'Exam', title: `${e.title}: ${labelOf(o(e.offeringId))}`, start: a.day, startTime: a.time, endTime: b.day === a.day ? b.time : '', location: e.room || '', description: `${e.type} · ${e.totalMarks} marks` }));
  }
  const courseTitle = new Map(lms.map((c) => [String(c._id), c.title]));
  for (const a of work) {
    if (!isTeacher && a.targetOfferingIds?.length && !a.targetOfferingIds.some((x) => ownIds.includes(String(x)))) continue;
    const due = localOf(a.dueAt);
    out.push(own({ _id: `work-${a._id}`, source: 'assignment', type: 'Deadline', title: `Assignment due: ${a.title}`, start: due.day, startTime: due.time, description: `${courseTitle.get(String(a.courseId)) || ''} · ${a.totalMarks} marks` }));
  }
  return out;
}

/** The office's view of class changes: one line per day and reason, for the departments of the account. */
async function officeDays(user, from, to) {
  if (!hasPermission(user, 'admin.makeup.view', 'admin.makeup.approve', 'admin.makeup.schedule', ...(scope.isScoped(user) ? ['dept.makeup.review'] : []))) return [];
  const ids = await scope.offeringIdsOf(user);
  const q = { date: t({ $gte: from, $lte: to }), ...(ids ? { offeringId: t({ $in: ids }) } : {}) };
  const [missed, sessions] = await Promise.all([
    MissedClass.find({ ...q, status: notRestored() }).select('date reason kind status').lean(),
    MakeupSession.find({ ...q, status: t({ $ne: 'Cancelled' }) }).select('date status').lean(),
  ]);
  const by = (rows, key) => { const m = new Map(); rows.forEach((r) => { const k = key(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }); return [...m.entries()]; };
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  return [
    ...by(missed, (r) => `${isoDay(r.date)}|${r.reason || r.kind}`).map(([k, rows]) => own({
      _id: `missed-${k}`, source: 'office', type: 'Cancelled Class', title: `${n(rows.length, 'class', 'classes')} cancelled: ${k.split('|')[1]}`, start: k.slice(0, 10), audience: 'Office',
      description: `${rows.filter((r) => r.status === 'Makeup Required').length} still need a makeup class (Makeup Classes → Missed classes).`,
    })),
    ...by(sessions, (r) => isoDay(r.date)).map(([k, rows]) => own({ _id: `makeup-${k}`, source: 'office', type: 'Makeup Class', title: n(rows.length, 'makeup class', 'makeup classes'), start: k, audience: 'Office' })),
  ];
}

/* ───────── Announcements ───────── */

/** Mongo condition of the campus announcements addressed to this person. */
async function announcementFilter(user) {
  const audiences = user.role === 'Admin' ? ['all', 'students', 'teachers', 'staff'] : ['all', AUDIENCE_OF_ROLE[user.role]];
  const all = user.role === 'Admin' && !scope.isScoped(user) && hasPermission(user, 'announcements.view');
  const deps = all ? null : await departmentsOf(user);
  const scopes = [{ scope: t({ $in: ['university', 'office'] }) }];
  if (deps === null) scopes.push({ scope: 'department' });
  else if (deps.length) scopes.push({ scope: 'department', departmentId: t({ $in: deps }) });
  return { $and: [{ $or: scopes }, { audience: t({ $in: audiences }) }, { $or: [{ expiresAt: null }, { expiresAt: t({ $gt: new Date() }) }] }] };
}

async function announcements(user, from, to) {
  const rows = await Announcement.find({ ...(await announcementFilter(user)), createdAt: t({ $gte: new Date(from.getTime() - ZONE_MS), $lte: new Date(to.getTime() + DAY_MS) }) })
    .select('title body scope createdAt departmentId').populate('departmentId', 'name').sort({ createdAt: -1 }).limit(100).lean();
  return rows.map((a) => {
    const at = localOf(a.createdAt);
    return own({ _id: `ann-${a._id}`, source: 'announcement', type: 'Announcement', title: a.title, start: at.day, startTime: at.time, description: a.body.length > 300 ? `${a.body.slice(0, 299)}…` : a.body, audience: 'All', scope: a.departmentId ? { level: 'department', label: a.departmentId.name } : null });
  });
}

/** Everything personal of the period. */
async function personalFeed(user, from, to) {
  const [days, news] = await Promise.all([user.role === 'Admin' ? officeDays(user, from, to) : ownDays(user, from, to), announcements(user, from, to)]);
  return [...days, ...news];
}

/* ───────── Terms and exam periods ───────── */

/** Semester dates as read-only events. */
function semesterEvents(s, scheduled = { Midterm: false, Final: false }) {
  const out = [];
  const add = (key, title, type, start, end = start, description = '') => out.push({
    _id: `sem-${s._id}-${key}`, source: 'semester', title, description, type, start: isoDay(start), end: isoDay(end || start),
    startTime: '', endTime: '', location: '', audience: 'All', editable: false,
  });
  add('start', `${s.name} begins`, 'Semester Start', s.startDate, s.startDate, 'First day of the semester.');
  add('end', `${s.name} ends`, 'Semester End', s.endDate, s.endDate, 'Last day of the semester.');
  // Exam weeks: the term's own dates, or the week planned after class 7 and class 14 until the office sets them.
  const plan = termPlan(s);
  add('classes', `Classes begin · ${s.name}`, 'Classes Begin', plan.start, plan.start, `Week 1 of ${plan.total}: every course has one class a week, classes 1–${plan.half} before the midterm exams.`);
  if (plan.total > plan.half) add('classes2', `Classes begin again · ${s.name}`, 'Classes Begin', plan.secondStart, plan.secondStart, `Classes ${plan.half + 1}–${plan.total} run until ${isoDay(plan.classesEnd)}.`);
  const exam = (key, label, type, x, after) => add(key, `${label} examinations${x.planned ? ' (planned)' : ''} · ${s.name}`, type, x.start, x.end,
    x.planned ? `Planned week after class ${after}; the examination office will confirm the dates.` : `${label} exam week, after class ${after}. Check your exam schedule for papers and rooms.`);
  if (!scheduled.Midterm) exam('mid', 'Midterm', 'Midterm Exam', plan.mid, plan.half);
  if (!scheduled.Final) exam('final', 'Final', 'Final Exam', plan.final, plan.total);
  // Holidays announced as calendar events are shown by the event itself.
  (s.holidays || []).filter((h) => !h.eventId).forEach((h, i) => add(`hol${i}`, h.name || 'Holiday', 'Holiday', h.date, h.date, 'University holiday: no classes.'));
  (s.prepDays || []).forEach((h, i) => add(`prep${i}`, h.name || 'Exam preparation', 'Holiday', h.date, h.date, 'Exam preparation day: no regular classes.'));
  return out;
}

/** Term dates and exam periods of the period that apply to this person, as calendar items. */
async function termItems(user, from, to) {
  const [semesters, schedules] = await Promise.all([
    Semester.find({ startDate: t({ $lte: new Date(to.getTime() + 200 * DAY_MS) }), endDate: t({ $gte: new Date(from.getTime() - 200 * DAY_MS) }), status: t({ $ne: 'Archived' }) }).lean(),
    visibleFor(user, {}),
  ]);
  // Exam periods come from the exam schedules, filtered to what applies to this person. Where a term has a published
  // Midterm/Final schedule the Semester's own exam-week dates are not shown again (no duplicates).
  const sessionIds = [...new Set(semesters.map((s) => String(s.sessionId)).filter(Boolean))];
  const [midSet, finSet] = await Promise.all([hasPublished(sessionIds, 'Midterm'), hasPublished(sessionIds, 'Final')]);
  const exams = schedules.filter((x) => x.status === 'Published').map((x) => ({
    _id: `exam-${x._id}`, source: 'exam', title: x.title, type: `${x.type} Exam`, start: isoDay(x.startDate), end: isoDay(x.endDate),
    description: [x.description, x.instructions].filter(Boolean).join(' · '), startTime: '', endTime: '', location: '',
    audience: x.shift === 'All' ? 'All' : x.shift, editable: false,
  }));
  return [...semesters.flatMap((s) => semesterEvents(s, { Midterm: midSet.has(String(s.sessionId)), Final: finSet.has(String(s.sessionId)) })), ...exams]
    .filter((e) => e.start <= isoDay(to) && e.end >= isoDay(from));
}

module.exports = { termItems, audiencesFor, scopeLabel, checkScope, mayManage, officeEvents, peopleFor, personalFeed, announcementFilter, SCOPE_FIELD, SCOPE_POP, levelOf };
