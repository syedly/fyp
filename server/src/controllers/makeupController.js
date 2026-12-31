/**
 * Makeup classes (spec v2, Phase 9).
 * Teacher applies -> coordinator reviews (optional) -> authorised admin approves / rejects -> admin schedules dated
 * sessions (each one checked for teacher, section, student and room clashes, holidays and room capacity) ->
 * teacher takes attendance per session and marks it completed with the syllabus topics covered.
 * Teachers can never put a class on the timetable themselves. Every change is in the audit log (auditTrail).
 * Classes lost to a holiday or cancelled by the office (MissedClass) are listed as "Makeup Required" until a makeup
 * session is booked for them, with or without a teacher's application; the session then fulfils the missed class.
 */
const mongoose = require('mongoose');
const MakeupRequest = require('../models/MakeupRequest');
const MakeupSession = require('../models/MakeupSession');
const CourseOffering = require('../models/CourseOffering');
const CourseEnrollment = require('../models/CourseEnrollment');
const SyllabusProgress = require('../models/SyllabusProgress');
const User = require('../models/User');
const Department = require('../models/Department');
const FacultyMember = require('../models/FacultyMember');
const MissedClass = require('../models/MissedClass');
const ClassSchedule = require('../models/ClassSchedule');
const Semester = require('../models/Semester');
const missed = require('../services/missedClasses');
const scope = require('../services/adminScope');
const { offeringConditions } = require('../services/offeringScope');
const { notify } = require('../services/notify');
const { sendCsv } = require('../services/csv');
const Counter = require('../models/Counter');
const { calendarChanged } = require('../services/calendarBus');
const { hasPermission, isSuperAdmin } = require('../constants/permissions');
const tt = require('../services/timetable');
const { approvedLeaves, leaveIndex, leaveInfo, scheduleOwners } = require('../services/classAttendance');
const { withTimetableLock } = require('../services/timetableLock');
const { DAY_NAMES, clock, overlaps, ownTimeProblem } = require('../constants/timetable');
const { statsFor, topicsOf } = require('./syllabusController');
const { makeupView, SCHEDULE_POP } = require('./timetableController');

const t = mongoose.trusted;
const fail = (res, status, error, code, extra = {}) => res.status(status).json({ error, code, ...extra });
const OPEN = ['Pending', 'Under Review', 'Approved', 'Scheduled'];

const canApprove = (u) => isSuperAdmin(u) || hasPermission(u, 'admin.makeup.approve');
const canSchedule = (u) => isSuperAdmin(u) || hasPermission(u, 'admin.makeup.schedule');
/** May open the makeup screens at all; WHAT is seen is cut to the account's departments (services/adminScope). */
const canView = (u) => u?.role === 'Admin' && (isSuperAdmin(u) || hasPermission(u, 'admin.makeup.view', 'admin.makeup.approve', 'admin.makeup.schedule', ...(scope.isScoped(u) ? ['dept.makeup.review'] : [])));
const adminSees = (u, request) => canView(u) && scope.inScope(u, request.departmentId);
const NO_PERMISSION = [403, 'You do not have permission for this action', 'MISSING_PERMISSION'];

/** People who should hear about a request: the approving offices (and Super Admins) + the Coordinator and Dean of its department. */
async function approvers(departmentId) {
  const dep = departmentId ? await Department.findById(departmentId._id || departmentId).select('facultyId').lean() : null;
  const or = [{ adminType: 'SuperAdmin' }, { adminType: 'SubAdmin', permissions: 'admin.makeup.approve' }];
  if (dep) or.push({ adminType: 'DepartmentCoordinator', departmentId: dep._id }, { adminType: 'FacultyDean', facultyId: dep.facultyId, permissions: 'admin.makeup.approve' });
  return User.find({ role: 'Admin', status: 'Active', $or: or }).distinct('_id');
}

const REQUEST_POP = [
  { path: 'teacherId', select: 'name email' },
  { path: 'offeringId', select: 'catalogCourseId sectionId sectionIds programId semesterId teacherId', populate: [
    { path: 'catalogCourseId', select: 'code title syllabus departmentId' }, { path: 'sectionId', select: 'name shift' }, { path: 'sectionIds', select: 'name shift' },
    { path: 'programId', select: 'name code' }, { path: 'semesterId', select: 'name' },
  ] },
  { path: 'departmentId', select: 'name code' },
  { path: 'review.by', select: 'name' },
  { path: 'decision.by', select: 'name' },
];

function requestView(r, extra = {}) {
  const o = r.offeringId || {};
  return {
    _id: r._id, requestNo: r.requestNo, status: r.status, createdAt: r.createdAt, updatedAt: r.updatedAt,
    teacher: r.teacherId ? { _id: r.teacherId._id, name: r.teacherId.name, email: r.teacherId.email } : null,
    offeringId: o._id, course: { code: o.catalogCourseId?.code || '', title: o.catalogCourseId?.title || '' },
    program: o.programId ? `${o.programId.code} · ${o.programId.name}` : '', semester: o.semesterId?.name || '',
    sections: [o.sectionId, ...(o.sectionIds || [])].filter((x) => x && x.name).map((x) => x.name).filter((n, i, a) => a.indexOf(n) === i),
    department: r.departmentId ? r.departmentId.name : '',
    totalTopics: r.totalTopics, completedTopics: r.completedTopics, remainingTopics: Math.max(0, r.totalTopics - r.completedTopics),
    reasonType: r.reasonType, reason: r.reason, classesRequired: r.classesRequired, estimatedHours: r.estimatedHours, mode: r.mode,
    preferredDays: (r.preferredDays || []).map((d) => DAY_NAMES[d]), preferredDayNumbers: r.preferredDays || [], preferredSlots: r.preferredSlots || [], remarks: r.remarks,
    review: { by: r.review?.by?.name || '', at: r.review?.at, remarks: r.review?.remarks || '', recommendedSlots: r.review?.recommendedSlots || '' },
    decision: { by: r.decision?.by?.name || '', at: r.decision?.at, reason: r.decision?.reason || '' },
    history: r.history || [],
    ...extra,
  };
}

async function loadRequest(id) {
  return MakeupRequest.findById(id).populate(REQUEST_POP);
}

/** Teacher name, ID, faculty and department for the auto-filled part of the form. */
async function teacherProfile(user) {
  const [fm, dept] = await Promise.all([
    FacultyMember.findOne({ userId: user._id }).select('employeeId').lean(),
    user.departmentId ? Department.findById(user.departmentId).populate('facultyId', 'name code').select('name code facultyId').lean() : null,
  ]);
  return {
    name: user.name, email: user.email, teacherId: fm?.employeeId || `T-${String(user._id).slice(-6).toUpperCase()}`,
    department: dept ? dept.name : '', faculty: dept?.facultyId?.name || '',
  };
}

/* ───────── Teacher ───────── */

async function context(req, res, next) {
  try {
    const { currentSemesters } = require('./timetableController');
    const sems = await currentSemesters();
    const offerings = await CourseOffering.find({ teacherId: req.user.sub, semesterId: t({ $in: sems.map((s) => s._id) }), status: t({ $in: tt.LIVE_OFFERING }) })
      .populate('catalogCourseId', 'code title syllabus').populate('sectionId', 'name shift').populate('sectionIds', 'name shift').populate('programId', 'name code').populate('semesterId', 'name').lean();
    const stats = await statsFor(offerings);
    res.json({
      teacher: await teacherProfile(req.authUser),
      offerings: offerings.map((o) => ({
        _id: o._id, course: { code: o.catalogCourseId?.code, title: o.catalogCourseId?.title }, program: o.programId ? `${o.programId.code} · ${o.programId.name}` : '',
        semester: o.semesterId?.name || '', sections: [o.sectionId, ...(o.sectionIds || [])].filter((x) => x && x.name).map((x) => x.name).filter((n, i, a) => a.indexOf(n) === i),
        shift: o.sectionId?.shift || 'Regular', syllabus: stats.get(String(o._id)),
      })),
    });
  } catch (err) { next(err); }
}

async function createRequest(req, res, next) {
  try {
    const b = req.body;
    const offering = await CourseOffering.findById(b.offeringId).populate('catalogCourseId', 'syllabus departmentId').populate('programId', 'departmentId').lean();
    if (!offering) return fail(res, 400, 'Course offering not found', 'VALIDATION_ERROR');
    if (String(offering.teacherId || '') !== String(req.user.sub)) return fail(res, 403, 'You can only request makeup classes for your own courses', 'FORBIDDEN');
    if (!tt.LIVE_OFFERING.includes(offering.status)) return fail(res, 400, 'This course is not running', 'VALIDATION_ERROR');
    const open = await MakeupRequest.exists({ offeringId: offering._id, status: t({ $in: ['Pending', 'Under Review'] }) });
    if (open) return fail(res, 409, 'You already have a request for this course waiting for a decision', 'REQUEST_OPEN');
    // Topic counts come from the real syllabus progress when the course has a syllabus; otherwise the teacher's figures.
    const stats = (await statsFor([offering])).get(String(offering._id));
    let totalTopics = Number(b.totalTopics) || 0;
    let completedTopics = Number(b.completedTopics) || 0;
    if (stats.total) ({ total: totalTopics, completed: completedTopics } = stats);
    if (completedTopics > totalTopics) return fail(res, 400, 'Completed topics cannot exceed total topics', 'VALIDATION_ERROR');
    const departmentId = offering.catalogCourseId?.departmentId || offering.programId?.departmentId || req.authUser.departmentId || null;
    const item = await MakeupRequest.create({
      requestNo: `MUR-${String(await Counter.next('makeup-request')).padStart(4, '0')}`, teacherId: req.user.sub, offeringId: offering._id, sectionId: offering.sectionId || null, departmentId,
      totalTopics, completedTopics, reasonType: b.reasonType || 'Syllabus behind', reason: b.reason, classesRequired: b.classesRequired, estimatedHours: b.estimatedHours || 0,
      mode: b.mode || 'One-time', preferredDays: b.preferredDays || [], preferredSlots: b.preferredSlots || [], remarks: b.remarks || '',
      history: [{ by: req.user.sub, status: 'Pending', note: 'Submitted' }],
    });
    const full = await loadRequest(item._id);
    notify(req.app.get('io'), await approvers(departmentId), {
      type: 'makeup', title: `New makeup class application ${item.requestNo}`, body: `${req.authUser.name}: ${full.offeringId?.catalogCourseId?.code || ''} — ${b.classesRequired} class(es)`, link: '/admin/makeup',
    });
    res.status(201).json({ item: requestView(full.toObject()) });
  } catch (err) { next(err); }
}

/* ───────── Lists ───────── */

async function listRequests(req, res, next) {
  try {
    const u = req.authUser;
    const q = {};
    if (req.query.status) q.status = req.query.status;
    if (u.role === 'Teacher') q.teacherId = u._id;
    else if (u.role !== 'Admin') return fail(res, 403, 'Not allowed', 'FORBIDDEN');
    else if (!canView(u)) return fail(res, ...NO_PERMISSION);
    else Object.assign(q, scope.deptFilter(u));
    const rows = await MakeupRequest.find(q).populate(REQUEST_POP).sort({ createdAt: -1 }).limit(300).lean();
    const counts = await MakeupSession.aggregate([
      { $match: { requestId: { $in: rows.map((r) => r._id) } } },
      { $group: { _id: { r: '$requestId', s: '$status' }, n: { $sum: 1 } } },
    ]);
    const by = {};
    for (const c of counts) {
      const k = String(c._id.r);
      by[k] = by[k] || { Scheduled: 0, Completed: 0, Cancelled: 0 };
      by[k][c._id.s] = c.n;
    }
    res.json({ items: rows.map((r) => requestView(r, { sessions: by[String(r._id)] || { Scheduled: 0, Completed: 0, Cancelled: 0 } })) });
  } catch (err) { next(err); }
}

async function getRequest(req, res, next) {
  try {
    const r = await loadRequest(req.params.id);
    if (!r) return fail(res, 404, 'Request not found', 'NOT_FOUND');
    const u = req.authUser;
    const own = u.role === 'Teacher' && String(r.teacherId?._id) === String(u._id);
    if (!own && !(u.role === 'Admin' && adminSees(u, r))) return fail(res, 404, 'Request not found', 'NOT_FOUND');
    const sessions = await MakeupSession.find({ requestId: r._id }).populate(SCHEDULE_POP[0]).populate('roomId', 'roomNumber').sort({ date: 1, startMin: 1 }).lean();
    const stats = (await statsFor([r.offeringId.toObject()])).get(String(r.offeringId._id));
    res.json({ item: requestView(r.toObject(), { sessions: sessions.map((m) => makeupView(m)), syllabus: stats }) });
  } catch (err) { next(err); }
}

/* ───────── Review / decision / cancel ───────── */

async function reviewRequest(req, res, next) {
  try {
    const r = await loadRequest(req.params.id);
    if (!r || !adminSees(req.authUser, r)) return fail(res, 404, 'Request not found', 'NOT_FOUND');
    if (!['Pending', 'Under Review'].includes(r.status)) return fail(res, 409, `This request is ${r.status}`, 'INVALID_STATE');
    r.status = 'Under Review';
    r.review = { by: req.user.sub, at: new Date(), remarks: req.body.remarks || '', recommendedSlots: req.body.recommendedSlots || '' };
    r.history.push({ by: req.user.sub, status: 'Under Review', note: req.body.remarks || 'Reviewed' });
    await r.save();
    notify(req.app.get('io'), [r.teacherId._id], { type: 'makeup', title: `Makeup application ${r.requestNo} is under review`, body: req.body.remarks || '', link: '/teacher/makeup' });
    if (scope.isScoped(req.authUser)) {
      notify(req.app.get('io'), (await approvers(null)).filter((id) => String(id) !== String(req.user.sub)), { type: 'makeup', title: `Makeup application ${r.requestNo} awaiting approval`, body: `Reviewed by ${req.authUser.name}`, link: '/admin/makeup' });
    }
    res.json({ item: requestView((await loadRequest(r._id)).toObject()) });
  } catch (err) { next(err); }
}

async function decideRequest(req, res, next) {
  try {
    const r = await loadRequest(req.params.id);
    if (!r || !adminSees(req.authUser, r)) return fail(res, 404, 'Request not found', 'NOT_FOUND');
    if (!['Pending', 'Under Review'].includes(r.status)) return fail(res, 409, `This request is already ${r.status}`, 'INVALID_STATE');
    const { decision, reason } = req.body;
    if (decision === 'Rejected' && !String(reason || '').trim()) return fail(res, 400, 'Give a reason for the rejection', 'REASON_REQUIRED');
    r.status = decision;
    r.decision = { by: req.user.sub, at: new Date(), reason: reason || '' };
    r.history.push({ by: req.user.sub, status: decision, note: reason || '' });
    await r.save();
    notify(req.app.get('io'), [r.teacherId._id], {
      type: 'makeup', title: `Makeup application ${r.requestNo} ${decision.toLowerCase()}`, body: decision === 'Rejected' ? reason : 'It will be scheduled on the timetable shortly.', link: '/teacher/makeup',
    });
    res.json({ item: requestView((await loadRequest(r._id)).toObject()) });
  } catch (err) { next(err); }
}

async function cancelRequest(req, res, next) {
  try {
    const r = await loadRequest(req.params.id);
    if (!r) return fail(res, 404, 'Request not found', 'NOT_FOUND');
    const u = req.authUser;
    const own = u.role === 'Teacher' && String(r.teacherId._id) === String(u._id);
    const admin = u.role === 'Admin' && (canApprove(u) || canSchedule(u)) && adminSees(u, r);
    if (!own && !admin) return fail(res, 404, 'Request not found', 'NOT_FOUND');
    if (!OPEN.includes(r.status)) return fail(res, 409, `This request is ${r.status}`, 'INVALID_STATE');
    if (own && r.status === 'Scheduled') return fail(res, 409, 'Scheduled makeup classes can only be cancelled by the timetable office', 'INVALID_STATE');
    const future = await MakeupSession.find({ requestId: r._id, status: 'Scheduled' }).lean();
    await MakeupSession.updateMany({ requestId: r._id, status: 'Scheduled' }, { $set: { status: 'Cancelled', cancelReason: req.body.reason || 'Request cancelled' } });
    for (const s of future) await missed.makeupCancelled(s._id); // the missed classes need a makeup again
    r.status = 'Cancelled';
    r.history.push({ by: req.user.sub, status: 'Cancelled', note: req.body.reason || '' });
    await r.save();
    if (future.length) await tellSessions(req, r.offeringId, `Makeup classes cancelled: ${r.offeringId.catalogCourseId?.code || ''}`, `${future.length} scheduled makeup class(es) were cancelled`);
    else if (!own) notify(req.app.get('io'), [r.teacherId._id], { type: 'makeup', title: `Makeup application ${r.requestNo} cancelled`, body: req.body.reason || '', link: '/teacher/makeup' });
    res.json({ item: requestView((await loadRequest(r._id)).toObject()) });
  } catch (err) { next(err); }
}

/** Notifies the teachers and enrolled students of a class (with everybody taught together with it) about makeup changes. */
async function tellSessions(req, offering, title, body) {
  const io = req.app.get('io');
  const { teachers, students } = (await missed.peopleOf([offering._id])).get(String(offering._id));
  calendarChanged(req, { action: 'makeup' });
  await Promise.all([
    notify(io, teachers, { type: 'makeup', title, body, link: '/teacher/makeup' }),
    notify(io, students, { type: 'makeup', title, body, link: '/student/timetable' }),
  ]);
}

/* ───────── Scheduling ───────── */

/** A makeup class takes a slot of its day, or a time the office chose inside the teaching day. */
function timeProblems({ startMin, endMin }) {
  const bad = ownTimeProblem(startMin, endMin);
  return bad ? [{ type: 'time', message: bad }] : [];
}

/** Checks a list of dated sessions against the timetable and against each other. */
async function checkSessions(ctx, sessions, ignoreId = null) {
  const rooms = await tt.activeRooms();
  const out = [];
  for (const s of sessions) {
    const date = tt.dayDate(s.date);
    if (!date) { out.push({ ...s, problems: [{ type: 'date', message: 'Invalid date' }], rooms: [] }); continue; }
    const tp = timeProblems(s);
    const r = tp.length ? { date: tt.isoDay(date), startMin: s.startMin, endMin: s.endMin, roomId: s.roomId || null, problems: tp, rooms: [] }
      : await tt.checkMakeup(ctx, { date, startMin: Number(s.startMin), endMin: Number(s.endMin), roomId: s.roomId || null, ignoreId }, rooms);
    if (!s.roomId && !tp.length) r.problems.push({ type: 'room', message: 'Choose a classroom' });
    out.push({ ...r, day: DAY_NAMES[date.getUTCDay()], time: `${clock(Number(s.startMin))}–${clock(Number(s.endMin))}` });
  }
  // Two new sessions of the same course may not overlap each other.
  out.forEach((a, i) => out.slice(i + 1).forEach((b) => {
    if (a.date === b.date && overlaps(Number(a.startMin), Number(a.endMin), Number(b.startMin), Number(b.endMin))) b.problems.push({ type: 'batch', message: `Overlaps another new session on ${a.date}` });
  }));
  return out;
}

async function previewRequest(req, res, next) {
  try {
    const r = await MakeupRequest.findById(req.params.id).lean();
    if (!r || !adminSees(req.authUser, r)) return fail(res, 404, 'Request not found', 'NOT_FOUND');
    if (!['Approved', 'Scheduled'].includes(r.status)) return fail(res, 409, 'Only approved requests can be scheduled', 'INVALID_STATE');
    const ctx = await tt.offeringContext(r.offeringId);
    const dates = tt.recurrenceDates(req.body);
    if (!dates.length) return fail(res, 400, 'No dates: check the recurrence, start date, weekdays or custom dates', 'VALIDATION_ERROR');
    const { startMin, endMin, roomId } = req.body;
    const rows = await checkSessions(ctx, dates.map((d) => ({ date: tt.isoDay(d), startMin, endMin, roomId: roomId || null })));
    // Without a chosen room, propose the smallest free room that fits for each date.
    if (!roomId) for (const row of rows) if (row.rooms[0]) { row.roomId = String(row.rooms[0]._id); row.problems = row.problems.filter((p) => p.message !== 'Choose a classroom'); }
    res.json({ size: ctx.size, shift: ctx.shift, sessions: rows, ok: rows.every((x) => !x.problems.length) });
  } catch (err) { next(err); }
}

async function scheduleRequest(req, res, next) {
  try {
    const r = await loadRequest(req.params.id);
    if (!r || !adminSees(req.authUser, r)) return fail(res, 404, 'Request not found', 'NOT_FOUND');
    if (!['Approved', 'Scheduled'].includes(r.status)) return fail(res, 409, 'Only approved requests can be scheduled', 'INVALID_STATE');
    const ctx = await tt.offeringContext(r.offeringId._id);
    const title = req.body.title || `Makeup: ${ctx.label}`;
    const { rows, docs } = await withTimetableLock(async () => {
      const checked = await checkSessions(ctx, req.body.sessions);
      if (checked.some((x) => x.problems.length)) return { rows: checked, docs: null };
      const made = await MakeupSession.insertMany(checked.map((x) => ({
        requestId: r._id, offeringId: ctx.offering._id, semesterId: ctx.semester._id, title, date: tt.dayDate(x.date), startMin: Number(x.startMin), endMin: Number(x.endMin), roomId: x.roomId,
      })));
      return { rows: checked, docs: made };
    });
    if (!docs) return fail(res, 409, 'Some sessions clash or are not allowed: change those dates, slots or rooms', 'MAKEUP_CONFLICTS', { sessions: rows });
    await missed.linkSessions(ctx.offering._id, docs); // they replace the course's cancelled classes, oldest first
    r.status = 'Scheduled';
    r.history.push({ by: req.user.sub, status: 'Scheduled', note: `${docs.length} session(s) scheduled` });
    await r.save();
    const first = rows[0];
    await tellSessions(req, ctx.offering, `Makeup class scheduled: ${ctx.label}`,
      `${docs.length} session(s), first on ${first.day} ${first.date} ${first.time}, room ${(await roomName(first.roomId))}. Shown as MAKEUP CLASS on your timetable.`);
    const sessions = await MakeupSession.find({ _id: t({ $in: docs.map((d) => d._id) }) }).populate(SCHEDULE_POP[0]).populate('roomId', 'roomNumber').sort({ date: 1 }).lean();
    res.status(201).json({ item: requestView((await loadRequest(r._id)).toObject()), sessions: sessions.map((m) => makeupView(m)) });
  } catch (err) { next(err); }
}

async function roomName(id) {
  const Classroom = require('../models/Classroom');
  return (await Classroom.findById(id).select('roomNumber').lean())?.roomNumber || '';
}

async function loadSession(id) {
  return MakeupSession.findById(id).populate({ path: 'offeringId', select: 'teacherId catalogCourseId sectionId sectionIds programId mergedClassId', populate: [{ path: 'catalogCourseId', select: 'code title syllabus departmentId' }, { path: 'programId', select: 'departmentId' }, { path: 'mergedClassId', select: 'status teacherIds sectionIds courseOfferingIds' }, { path: 'sectionId', select: 'name shift' }, { path: 'sectionIds', select: 'name shift' }] }).populate('roomId', 'roomNumber');
}

async function rescheduleSession(req, res, next) {
  try {
    const s = await loadSession(req.params.id);
    if (!s || !sessionAccess(req.authUser, s)) return fail(res, 404, 'Session not found', 'NOT_FOUND');
    if (s.status !== 'Scheduled') return fail(res, 409, `This session is ${s.status}`, 'INVALID_STATE');
    const ctx = await tt.offeringContext(s.offeringId._id);
    const wanted = { date: req.body.date || tt.isoDay(s.date), startMin: req.body.startMin ?? s.startMin, endMin: req.body.endMin ?? s.endMin, roomId: req.body.roomId || String(s.roomId._id) };
    const before = `${tt.isoDay(s.date)} ${clock(s.startMin)}`;
    const row = await withTimetableLock(async () => {
      const [checked] = await checkSessions(ctx, [wanted], s._id);
      if (checked.problems.length) return checked;
      Object.assign(s, { date: tt.dayDate(checked.date), startMin: Number(checked.startMin), endMin: Number(checked.endMin), roomId: checked.roomId });
      await s.save();
      return checked;
    });
    if (row.problems.length) return fail(res, 409, 'The new time is not available', 'MAKEUP_CONFLICTS', { sessions: [row] });
    await tellSessions(req, s.offeringId, `Makeup class rescheduled: ${ctx.label}`, `${before} moved to ${row.day} ${row.date} ${row.time}, room ${await roomName(row.roomId)}`);
    res.json({ item: makeupView((await loadSession(s._id)).toObject()) });
  } catch (err) { next(err); }
}

async function cancelSession(req, res, next) {
  try {
    const s = await loadSession(req.params.id);
    if (!s || !sessionAccess(req.authUser, s)) return fail(res, 404, 'Session not found', 'NOT_FOUND');
    if (s.status !== 'Scheduled') return fail(res, 409, `This session is ${s.status}`, 'INVALID_STATE');
    s.status = 'Cancelled';
    s.cancelReason = req.body.reason || '';
    await s.save();
    await missed.makeupCancelled(s._id);
    await tellSessions(req, s.offeringId, `Makeup class cancelled: ${s.offeringId.catalogCourseId?.code || ''}`, `${DAY_NAMES[s.date.getUTCDay()]} ${tt.isoDay(s.date)} ${clock(s.startMin)}${s.cancelReason ? ` — ${s.cancelReason}` : ''}`);
    await settleRequest(req, s.requestId);
    res.json({ item: makeupView((await loadSession(s._id)).toObject()) });
  } catch (err) { next(err); }
}

/** A scheduled request becomes Completed once none of its sessions is still scheduled and at least one was held. */
async function settleRequest(req, requestId) {
  if (!requestId) return; // booked by the office for a cancelled class
  const r = await MakeupRequest.findById(requestId);
  if (!r || r.status !== 'Scheduled') return;
  const left = await MakeupSession.countDocuments({ requestId, status: 'Scheduled' });
  const held = await MakeupSession.countDocuments({ requestId, status: 'Completed' });
  if (left || !held) return;
  r.status = 'Completed';
  r.history.push({ by: req.user.sub, status: 'Completed', note: `${held} session(s) held` });
  await r.save();
  notify(req.app.get('io'), await approvers(r.departmentId), { type: 'makeup', title: `Makeup classes completed: ${r.requestNo}`, body: `${held} session(s) held`, link: '/admin/makeup' });
}

/* ───────── Sessions: lists, attendance, completion ───────── */

async function listSessions(req, res, next) {
  try {
    const u = req.authUser;
    const q = {};
    if (req.query.status) q.status = req.query.status;
    if (req.query.requestId) q.requestId = req.query.requestId;
    if (req.query.from || req.query.to) q.date = t({ ...(req.query.from ? { $gte: tt.dayDate(req.query.from) } : {}), ...(req.query.to ? { $lte: tt.dayDate(req.query.to) } : {}) });
    if (u.role === 'Teacher') q.offeringId = t({ $in: await missed.groupIds(await CourseOffering.find({ teacherId: u._id }).distinct('_id')) });
    else if (u.role === 'Student') q.offeringId = t({ $in: await missed.groupIds(await CourseEnrollment.find({ studentId: u._id, status: t({ $in: ['Enrolled', 'Completed'] }) }).distinct('offeringId')) });
    else if (!canView(u)) return fail(res, ...NO_PERMISSION);
    else { const mine = await scope.offeringIdsOf(u); if (mine) q.offeringId = t({ $in: mine }); }
    const rows = await MakeupSession.find(q).populate(SCHEDULE_POP[0]).populate('roomId', 'roomNumber').sort({ date: 1, startMin: 1 }).limit(500).lean();
    res.json({ items: rows.map((m) => makeupView(m, u.role === 'Student' ? u._id : null)) });
  } catch (err) { next(err); }
}

/** Teacher of the session's class (also of its merged class), or an admin who can see makeup classes of its department. */
function sessionAccess(u, s) {
  if (u.role === 'Teacher') return tt.teacherIdsOf(s.offeringId).includes(String(u._id)) ? 'teacher' : null;
  return canView(u) && scope.offeringInScope(u, s.offeringId) ? 'admin' : null;
}

/** Enrolled students of the class; a merged class is one room, so the students of every member offering. */
async function roster(offering) {
  const members = tt.mergeOn(offering)?.courseOfferingIds || [offering._id];
  const rows = await CourseEnrollment.find({ offeringId: t({ $in: [...members] }), status: 'Enrolled' }).populate('studentId', 'name email registrationNo').lean();
  const seen = new Set();
  return rows.filter((r) => r.studentId && !seen.has(String(r.studentId._id)) && seen.add(String(r.studentId._id))).map((r) => ({ _id: r.studentId._id, name: r.studentId.name, email: r.studentId.email, registrationNo: r.studentId.registrationNo || '' }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function getSession(req, res, next) {
  try {
    const s = await loadSession(req.params.id);
    if (!s) return fail(res, 404, 'Session not found', 'NOT_FOUND');
    const access = sessionAccess(req.authUser, s);
    if (!access) return fail(res, 404, 'Session not found', 'NOT_FOUND');
    const students = await roster(s.offeringId);
    const marks = new Map((s.attendance || []).map((a) => [String(a.studentId), a]));
    const leaveOn = leaveIndex(await approvedLeaves(students.map((st) => st._id), s.date, s.date));
    const topics = topicsOf(s.offeringId.catalogCourseId);
    const progress = await SyllabusProgress.find({ offeringId: s.offeringId._id }).select('topicId status').lean();
    const status = new Map(progress.map((p) => [String(p.topicId), p.status]));
    res.json({
      item: makeupView(s.toObject()),
      students: students.map((st) => {
        const a = marks.get(String(st._id));
        const leave = leaveOn(st._id, s.date);
        if (a?.source === 'override') return { ...st, status: a.status, locked: 'override', override: { reason: a.overrideReason } };
        if (leave) return { ...st, status: 'Approved Leave', locked: 'leave', leave: leaveInfo(leave) };
        return { ...st, status: a && a.status !== 'Approved Leave' ? a.status : null, locked: null };
      }),
      topics: topics.map((tp) => ({ _id: tp._id, title: tp.title, chapter: tp.chapter, week: tp.week, status: status.get(String(tp._id)) || 'Not Started', coveredHere: (s.topicsCovered || []).some((x) => String(x) === String(tp._id)) })),
      notes: s.notes,
      canEdit: access === 'teacher',
      canOverride: isSuperAdmin(req.authUser),
    });
  } catch (err) { next(err); }
}

async function saveAttendance(req, res, next) {
  try {
    const s = await loadSession(req.params.id);
    if (!s || sessionAccess(req.authUser, s) !== 'teacher') return fail(res, 404, 'Session not found', 'NOT_FOUND');
    if (s.status === 'Cancelled') return fail(res, 409, 'This session was cancelled', 'INVALID_STATE');
    if (s.date > tt.todayUTC()) return fail(res, 409, 'Attendance opens on the day of the class', 'TOO_EARLY');
    const records = req.body.records || [];
    const ids = records.map((x) => String(x.studentId));
    if (new Set(ids).size !== ids.length) return fail(res, 400, 'A student appears twice', 'DUPLICATE_STUDENT');
    const allowed = new Set((await roster(s.offeringId)).map((st) => String(st._id)));
    const stranger = ids.find((id) => !allowed.has(id));
    if (stranger) return fail(res, 400, 'Only students enrolled in this course can be marked', 'NOT_ENROLLED');
    // "Approved Leave" comes only from an approved leave application; Super Admin overrides are kept as they are.
    const leaveOn = leaveIndex(await approvedLeaves([...allowed], s.date, s.date));
    const locked = new Map();
    for (const a of s.attendance || []) if (a.source === 'override') locked.set(String(a.studentId), a.toObject());
    for (const id of allowed) {
      const leave = !locked.has(id) && leaveOn(id, s.date);
      if (leave) locked.set(id, { studentId: id, status: 'Approved Leave', source: 'leave', leaveId: leave._id });
    }
    for (const x of records) {
      const lock = locked.get(String(x.studentId));
      if (lock ? x.status !== lock.status : x.status === 'Approved Leave') {
        return fail(res, 400, lock ? 'This student\'s attendance is locked (approved leave or a Super Admin decision)' : 'Approved Leave comes from an approved leave application and cannot be set by hand', 'LEAVE_LOCKED');
      }
    }
    const kept = (s.attendance || []).filter((a) => a.source !== 'override' && a.source !== 'leave' && !locked.has(String(a.studentId)) && !ids.includes(String(a.studentId))).map((a) => a.toObject());
    s.attendance = [...locked.values(), ...kept, ...records.filter((x) => !locked.has(String(x.studentId))).map((x) => ({ studentId: x.studentId, status: x.status, source: 'teacher' }))];
    s.attendanceTakenAt = new Date();
    await s.save();
    const counts = s.attendance.reduce((m, a) => ({ ...m, [a.status]: (m[a.status] || 0) + 1 }), {});
    res.json({ ok: true, counts, marked: s.attendance.length, enrolled: allowed.size });
  } catch (err) { next(err); }
}

async function completeSession(req, res, next) {
  try {
    const s = await loadSession(req.params.id);
    if (!s || sessionAccess(req.authUser, s) !== 'teacher') return fail(res, 404, 'Session not found', 'NOT_FOUND');
    if (s.status !== 'Scheduled') return fail(res, 409, `This session is ${s.status}`, 'INVALID_STATE');
    if (s.date > tt.todayUTC()) return fail(res, 409, 'A class can be completed on or after its date', 'TOO_EARLY');
    if (!s.attendanceTakenAt) return fail(res, 409, 'Take attendance before completing the class', 'ATTENDANCE_REQUIRED');
    const valid = new Set(topicsOf(s.offeringId.catalogCourseId).map((tp) => String(tp._id)));
    const topicIds = [...new Set((req.body.topicIds || []).map(String))];
    if (topicIds.some((id) => !valid.has(id))) return fail(res, 400, 'Unknown syllabus topic', 'VALIDATION_ERROR');
    s.status = 'Completed';
    s.completedAt = new Date();
    s.topicsCovered = topicIds;
    s.notes = req.body.notes || '';
    await s.save();
    await missed.makeupCompleted(s._id); // the class it replaces is fulfilled
    calendarChanged(req, { action: 'makeup' });
    if (topicIds.length) {
      await SyllabusProgress.bulkWrite(topicIds.map((topicId) => ({
        updateOne: { filter: { offeringId: s.offeringId._id, topicId }, update: { $set: { status: 'Completed', makeupSessionId: s._id, updatedBy: req.user.sub } }, upsert: true },
      })));
    }
    await settleRequest(req, s.requestId);
    const stats = (await statsFor([s.offeringId.toObject()])).get(String(s.offeringId._id));
    res.json({ item: makeupView((await loadSession(s._id)).toObject()), syllabus: stats });
  } catch (err) { next(err); }
}

/* ───────── Cancelled classes that need a makeup ───────── */

const MISSED_POP = [
  { path: 'offeringId', select: 'offeringId catalogCourseId programId sectionId sectionIds teacherId mergedClassId status', populate: [
    { path: 'catalogCourseId', select: 'code title departmentId', populate: { path: 'departmentId', select: 'name code facultyId', populate: { path: 'facultyId', select: 'name code' } } },
    { path: 'programId', select: 'code name departmentId', populate: { path: 'departmentId', select: 'name facultyId', populate: { path: 'facultyId', select: 'name code' } } },
    { path: 'sectionId', select: 'name semesterNumber shift' }, { path: 'sectionIds', select: 'name' }, { path: 'teacherId', select: 'name email' },
    { path: 'mergedClassId', select: 'status teacherIds courseOfferingIds label mergedClassCode' },
  ] },
  { path: 'semesterId', select: 'name status' },
  { path: 'cancelledBy', select: 'name' },
  { path: 'makeupSessionId', select: 'date startMin endMin roomId status', populate: { path: 'roomId', select: 'roomNumber' } },
];

function missedView(m) {
  const o = m.offeringId || {};
  // A course taught to a program belongs to the program's department; one without a program to its own.
  const dep = o.programId?.departmentId || o.catalogCourseId?.departmentId || null;
  const s = m.makeupSessionId;
  return {
    _id: m._id, status: m.status, kind: m.kind, reason: m.reason, number: m.classNumber, period: m.period, term: m.semesterId?.name || '', cancelledBy: m.cancelledBy?.name || '',
    date: tt.isoDay(m.date), dayName: DAY_NAMES[new Date(m.date).getUTCDay()], startMin: m.startMin, endMin: m.endMin, time: `${clock(m.startMin)}–${clock(m.endMin)}`,
    offeringId: o._id, course: { code: o.catalogCourseId?.code || '', title: o.catalogCourseId?.title || '' }, teacher: o.teacherId ? { _id: o.teacherId._id, name: o.teacherId.name, email: o.teacherId.email } : null,
    faculty: dep?.facultyId?.name || '', department: dep?.name || '', program: o.programId ? { code: o.programId.code, name: o.programId.name } : null, semesterNumber: o.sectionId?.semesterNumber || null,
    sections: [o.sectionId, ...(o.sectionIds || [])].filter((x) => x && x.name).map((x) => x.name).filter((n, i, a) => a.indexOf(n) === i), combined: tt.mergeOn(o)?.label || null,
    makeup: s ? { _id: s._id, date: tt.isoDay(s.date), dayName: DAY_NAMES[new Date(s.date).getUTCDay()], time: `${clock(s.startMin)}–${clock(s.endMin)}`, room: s.roomId?.roomNumber || '', status: s.status } : null,
  };
}

/** Offerings whose cancelled classes the caller may see, as a filter value (null = all). */
async function missedArea(u, query = {}) {
  if (u.role === 'Teacher') return missed.groupIds(await CourseOffering.find({ teacherId: u._id }).distinct('_id'));
  const area = await scope.offeringFilter(u);
  const and = [...(await offeringConditions(query)), ...(area ? [area] : [])];
  // A merged class has its record on the host offering: a filter on a member program must still find it.
  return and.length ? missed.groupIds(await CourseOffering.find({ $and: and }).distinct('_id')) : null;
}

/**
 * Cancelled classes with their makeup: the office (own departments for a Dean or Coordinator) or a teacher's own.
 * Running and coming terms unless ?semesterId is given; ?status filters after the counts.
 */
async function listMissed(req, res, next) {
  try {
    const u = req.authUser;
    if (u.role !== 'Teacher' && !canView(u)) return fail(res, ...NO_PERMISSION);
    const terms = req.query.semesterId ? [req.query.semesterId] : await Semester.find({ status: t({ $in: ['Upcoming', 'Active'] }) }).distinct('_id');
    const q = { semesterId: t({ $in: terms }), status: missed.notRestored() };
    const area = await missedArea(u, req.query);
    if (area) q.offeringId = t({ $in: area });
    if (req.query.from || req.query.to) q.date = t({ ...(req.query.from ? { $gte: tt.dayDate(req.query.from) } : {}), ...(req.query.to ? { $lte: tt.dayDate(req.query.to) } : {}) });
    const [required, scheduled, completed] = await Promise.all(['Makeup Required', 'Makeup Scheduled', 'Makeup Completed'].map((status) => MissedClass.countDocuments({ $and: [q, { status }] })));
    if (req.query.status) q.status = req.query.status;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const total = await MissedClass.countDocuments(q);
    const pages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(pages, Math.max(1, Number(req.query.page) || 1));
    const rows = await MissedClass.find(q).sort({ date: 1, startMin: 1, _id: 1 }).skip((page - 1) * limit).limit(limit).populate(MISSED_POP).lean();
    res.json({ items: rows.filter((r) => r.offeringId).map(missedView), counts: { required, scheduled, completed }, total, page, pages, limit, canSchedule: u.role === 'Admin' && canSchedule(u) });
  } catch (err) { next(err); }
}

/** The record when the caller may act on it; answers and returns null otherwise. */
async function loadMissed(req, res) {
  const m = await MissedClass.findById(req.params.id).populate(MISSED_POP).lean();
  if (!m?.offeringId || m.status === 'Restored') { fail(res, 404, 'Cancelled class not found', 'NOT_FOUND'); return null; }
  if (scope.isScoped(req.authUser) && !(await missedArea(req.authUser)).includes(String(m.offeringId._id))) { scope.deny(res); return null; }
  return m;
}

const wantedSession = (b) => ({ date: b.date, startMin: b.startMin, endMin: b.endMin, roomId: b.roomId || null });

/** Is this date, time and room free for the teacher, the section, its students and the room? Without a room: proposes one. */
async function checkMissed(req, res, next) {
  try {
    const m = await loadMissed(req, res);
    if (!m) return;
    const ctx = await tt.offeringContext(m.offeringId._id);
    const [row] = await checkSessions(ctx, [wantedSession(req.body)]);
    if (!req.body.roomId && row.rooms[0]) { row.roomId = String(row.rooms[0]._id); row.problems = row.problems.filter((p) => p.message !== 'Choose a classroom'); }
    res.json({ size: ctx.size, shift: ctx.shift, session: row, ok: !row.problems.length });
  } catch (err) { next(err); }
}

/** Books the makeup class of one cancelled class (no teacher application needed). */
async function scheduleMissed(req, res, next) {
  try {
    const m = await loadMissed(req, res);
    if (!m) return;
    if (m.status !== 'Makeup Required') return fail(res, 409, `This class already has its makeup (${m.status.toLowerCase()})`, 'INVALID_STATE');
    const ctx = await tt.offeringContext(m.offeringId._id);
    const { row, session, taken } = await withTimetableLock(async () => {
      const [checked] = await checkSessions(ctx, [wantedSession(req.body)]);
      if (checked.problems.length) return { row: checked };
      const made = await MakeupSession.create({
        offeringId: ctx.offering._id, semesterId: ctx.semester._id, title: req.body.title || `Makeup of class ${m.classNumber}: ${ctx.label}`, date: tt.dayDate(checked.date),
        startMin: Number(checked.startMin), endMin: Number(checked.endMin), roomId: checked.roomId,
      });
      if (await missed.claim(m._id, made._id)) return { row: checked, session: made };
      await made.deleteOne(); // somebody else booked it at the same moment
      return { row: checked, taken: true };
    });
    if (taken) return fail(res, 409, 'A makeup class was just booked for it', 'INVALID_STATE');
    if (!session) return fail(res, 409, row.problems[0].message, 'MAKEUP_CONFLICTS', { sessions: [row] });
    await tellSessions(req, ctx.offering, `Makeup class scheduled: ${ctx.label}`,
      `${row.day} ${row.date} ${row.time}, room ${await roomName(row.roomId)}. It replaces class ${m.classNumber} of ${tt.isoDay(m.date)} (${m.reason}).`);
    res.status(201).json({ item: missedView(await MissedClass.findById(m._id).populate(MISSED_POP).lean()) });
  } catch (err) { next(err); }
}

const missedFail = (res, err, next) => (err instanceof missed.MissedClassError ? fail(res, err.status, err.message, err.code) : next(err));

/** The office cancels one weekly class: { offeringId, date, reason }. Its teacher and students are told; a makeup is required. */
async function cancelRegular(req, res, next) {
  try {
    const picked = await CourseOffering.findById(req.body.offeringId).select('mergedClassId').lean();
    if (!picked) return fail(res, 404, 'Course not found', 'NOT_FOUND');
    // A merged class is held once, on the slot of its host offering.
    const owner = (await scheduleOwners([picked])).get(String(picked._id));
    const offering = await CourseOffering.findById(owner).populate('semesterId').populate('catalogCourseId', 'code title').lean();
    const date = tt.dayDate(req.body.date);
    if (!date) return fail(res, 400, 'date: must be a date', 'VALIDATION_ERROR');
    const record = await missed.cancelClass({ offering, date, reason: req.body.reason, by: req.user.sub, io: req.app.get('io') });
    res.status(201).json({ item: missedView(await MissedClass.findById(record._id).populate(MISSED_POP).lean()) });
  } catch (err) { missedFail(res, err, next); }
}

/** Takes a cancellation back, when the room, the teacher and the students are still free at that time. */
async function restoreRegular(req, res, next) {
  try {
    const m = await loadMissed(req, res);
    if (!m) return;
    if (m.kind === 'Cancelled' && m.date >= tt.todayUTC()) {
      const [ctx, slot, bookings] = await Promise.all([tt.offeringContext(m.offeringId._id), ClassSchedule.findOne({ offeringId: m.offeringId._id }).lean(), tt.bookingsOn(m.date)]);
      const clashes = await tt.conflictsFor(ctx, bookings, { startMin: m.startMin, endMin: m.endMin, roomId: slot?.roomId || null });
      if (clashes.length) return fail(res, 409, `The class cannot be held again: ${clashes[0].message}`, 'TIMETABLE_CLASH', { conflicts: clashes });
    }
    await missed.restoreClass({ record: m, offering: m.offeringId, io: req.app.get('io') });
    res.json({ ok: true });
  } catch (err) { missedFail(res, err, next); }
}

/** CSV report of makeup applications with session and attendance totals. */
async function report(req, res, next) {
  try {
    const q = {};
    Object.assign(q, scope.deptFilter(req.authUser));
    const rows = await MakeupRequest.find(q).populate(REQUEST_POP).sort({ createdAt: -1 }).lean();
    const sessions = await MakeupSession.find({ requestId: t({ $in: rows.map((r) => r._id) }) }).select('requestId status attendance').lean();
    const by = new Map();
    for (const s of sessions) {
      const k = String(s.requestId);
      const v = by.get(k) || { scheduled: 0, completed: 0, cancelled: 0, present: 0, marked: 0 };
      v[s.status.toLowerCase()] += 1;
      v.marked += (s.attendance || []).length;
      v.present += (s.attendance || []).filter((a) => ['Present', 'Late'].includes(a.status)).length;
      by.set(k, v);
    }
    sendCsv(res, 'makeup-classes.csv',
      ['Request', 'Status', 'Teacher', 'Course', 'Sections', 'Department', 'Topics done', 'Topics total', 'Classes asked', 'Scheduled', 'Completed', 'Cancelled', 'Attendance %', 'Submitted'],
      rows.map((r) => {
        const v = requestView(r);
        const s = by.get(String(r._id)) || { scheduled: 0, completed: 0, cancelled: 0, present: 0, marked: 0 };
        return [v.requestNo, v.status, v.teacher?.name || '', `${v.course.code} ${v.course.title}`, v.sections.join(' + '), v.department, v.completedTopics, v.totalTopics, v.classesRequired,
          s.scheduled, s.completed, s.cancelled, s.marked ? Math.round((s.present / s.marked) * 100) : '', tt.isoDay(r.createdAt)];
      }),
    );
  } catch (err) { next(err); }
}

module.exports = {
  context, createRequest, listRequests, getRequest, reviewRequest, decideRequest, cancelRequest,
  previewRequest, scheduleRequest, rescheduleSession, cancelSession, listSessions, getSession, saveAttendance, completeSession, report,
  listMissed, checkMissed, scheduleMissed, cancelRegular, restoreRegular,
};
