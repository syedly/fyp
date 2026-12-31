/**
 * Official class attendance (spec v2 Phase 10). Mounted at /api/class-attendance.
 *
 * - Teacher: the classes they teach on a date, the register of one meeting (Present / Absent / Late), save as
 *   draft or submit, a per-course summary. Only the offering's allocated teacher marks it.
 * - Approved Leave rows come from approved leave applications and are locked; only a Super Admin can override
 *   any row, with a reason (kept on the register and in the audit log).
 * - Student: own attendance by subject, by month and day by day, with their approved leaves.
 * - Office: daily, subject-wise, monthly, semester and teacher reports (admin.attendance.view / admin.reports.view
 *   for everything; a Department Coordinator or Dean only for their own departments), CSV on request.
 */
const mongoose = require('mongoose');
const ClassAttendance = require('../models/ClassAttendance');
const ClassSchedule = require('../models/ClassSchedule');
const CourseOffering = require('../models/CourseOffering');
const CourseEnrollment = require('../models/CourseEnrollment');
const MakeupSession = require('../models/MakeupSession');
const Attendance = require('../models/Attendance');
const Semester = require('../models/Semester');
const User = require('../models/User');
const { hasPermission, isSuperAdmin } = require('../constants/permissions');
const { clock, DAY_NAMES } = require('../constants/timetable');
const { dayDate, isoDay, todayUTC, DAY_MS } = require('../services/timetable');
const ca = require('../services/classAttendance');
const { weekOf } = require('../services/termPlan');
const { notify } = require('../services/notify');
const { sendCsv } = require('../services/csv');
const { currentSemesters } = require('./timetableController');
const { isScoped, offeringInScope } = require('../services/adminScope');
const { groupIds, classGroups, offDates } = require('../services/missedClasses');

const t = mongoose.trusted;
const fail = (res, status, error, code, extra = {}) => res.status(status).json({ error, ...(code ? { code } : {}), ...extra });
const LIVE = ['Planned', 'Active'];
const OFFERING_POP = [
  { path: 'catalogCourseId', select: 'code title departmentId creditHours' },
  { path: 'programId', select: 'code name departmentId' },
  { path: 'sectionId', select: 'name' },
  { path: 'sectionIds', select: 'name' },
  { path: 'semesterId' },
  { path: 'teacherId', select: 'name email' },
  { path: 'mergedClassId', select: 'mergedClassCode label status courseOfferingIds hostOfferingId teacherIds' },
];

const labelOf = (o) => `${o?.catalogCourseId?.code || ''} ${o?.catalogCourseId?.title || ''}`.trim();
const sectionsOf = (o) => [o?.sectionId, ...(o?.sectionIds || [])].filter((s) => s && s.name).map((s) => s.name).filter((n, i, a) => a.indexOf(n) === i);
const offeringView = (o) => ({
  _id: o._id, offeringId: o.offeringId, code: o.catalogCourseId?.code || '', title: o.catalogCourseId?.title || '', label: labelOf(o),
  program: o.programId?.code || o.programId?.name || '', sections: sectionsOf(o), semester: o.semesterId?.name || '', status: o.status,
  teacher: o.teacherId ? { _id: o.teacherId._id, name: o.teacherId.name } : null,
  combined: o.mergedClassId?.status === 'Active' ? { _id: o.mergedClassId._id, code: o.mergedClassId.mergedClassCode, label: o.mergedClassId.label } : null,
});
const deptsOf = (o) => [o?.catalogCourseId?.departmentId, o?.programId?.departmentId].filter(Boolean).map((d) => String(d._id || d));
// Whether an admin may see attendance at all; which offerings is decided by offeringInScope.
const seesReports = (u) => u?.role === 'Admin' && (isSuperAdmin(u) || hasPermission(u, 'admin.attendance.view', 'admin.reports.view', ...(isScoped(u) ? ['dept.attendance.view'] : [])));
const countBy = (rows) => rows.reduce((m, r) => (r.status ? { ...m, [r.status]: (m[r.status] || 0) + 1 } : m), {});
const monthOf = (d) => isoDay(d).slice(0, 7);

/** 'teacher' (own offering), 'office' (may view), or null. */
function accessTo(user, offering) {
  if (user.role === 'Teacher') return String(offering.teacherId?._id || offering.teacherId || '') === String(user._id) ? 'teacher' : null;
  return seesReports(user) && offeringInScope(user, offering) ? 'office' : null;
}

const loadOffering = (id) => (mongoose.isValidObjectId(id) ? CourseOffering.findById(id).populate(OFFERING_POP).lean() : null);

function parseDate(v, fallback = null) {
  if (!v) return fallback;
  return dayDate(v);
}

/** LMS check-ins on that day (students who used the live attendance code). */
async function checkInsOn(offering, date) {
  const courses = [...(await ca.lmsTargets([offering._id])).keys()];
  if (!courses.length) return new Set();
  const rows = await Attendance.find({ courseId: t({ $in: courses }), sessionOpenedAt: t({ $gte: date, $lt: new Date(date.getTime() + DAY_MS) }) }).select('presentStudents.studentId').lean();
  return new Set(rows.flatMap((r) => r.presentStudents.map((p) => String(p.studentId))));
}

/** Register rows: what each student's status is, and whether the teacher may change it. */
function registerRows(roster, sheet, leaveOn, date, checkedIn) {
  const rec = new Map((sheet?.records || []).map((r) => [String(r.studentId), r]));
  return roster.map((st) => {
    const r = rec.get(String(st._id));
    const leave = leaveOn(st._id, date);
    const base = { student: st, checkedIn: checkedIn.has(String(st._id)), leave: ca.leaveInfo(leave) };
    if (r?.source === 'override') return { ...base, status: r.status, locked: 'override', override: { reason: r.overrideReason, by: r.overriddenBy } };
    if (leave) return { ...base, status: 'Approved Leave', locked: 'leave' };
    if (r && r.status !== 'Approved Leave') return { ...base, status: r.status, locked: null };
    return { ...base, status: null, locked: null };
  });
}

/* ───────── Teacher: classes on a date ───────── */

async function myClasses(req, res, next) {
  try {
    const me = req.authUser;
    const date = parseDate(req.query.date, todayUTC());
    if (!date) return fail(res, 400, 'date: must be a date', 'VALIDATION_ERROR');
    const today = todayUTC();
    const offerings = await CourseOffering.find({ teacherId: me._id, status: t({ $in: LIVE }) }).populate(OFFERING_POP).lean();
    const ids = offerings.map((o) => o._id);
    const [groups, off] = await Promise.all([classGroups(ids), offDates(ids)]);
    const together = [...new Set([...groups.values()].flat())]; // with the offerings taught together with mine
    const [schedules, sheets, makeups, rosterCounts] = await Promise.all([
      ClassSchedule.find({ offeringId: t({ $in: ids }), ...ClassSchedule.visible() }).populate('roomId', 'roomNumber').lean(),
      ClassAttendance.find({ offeringId: t({ $in: ids }), date: t({ $gte: new Date(today.getTime() - 13 * DAY_MS), $lte: date > today ? date : today }) }).select('offeringId date status records.status').lean(),
      MakeupSession.find({ offeringId: t({ $in: together }), date, status: t({ $ne: 'Cancelled' }) }).populate('roomId', 'roomNumber').lean(),
      CourseEnrollment.aggregate([{ $match: { offeringId: { $in: [...ids, ...offerings.flatMap((o) => (o.mergedClassId?.status === 'Active' ? o.mergedClassId.courseOfferingIds : []))] }, status: { $in: ['Enrolled', 'Completed'] } } }, { $group: { _id: '$offeringId', n: { $sum: 1 } } }]),
    ]);
    const perOffering = new Map(rosterCounts.map((r) => [String(r._id), r.n]));
    // A merged class is taken once (on its host's slot) for the students of every member offering.
    const enrolled = new Map(offerings.map((o) => [String(o._id), o.mergedClassId?.status === 'Active'
      ? o.mergedClassId.courseOfferingIds.reduce((n, id) => n + (perOffering.get(String(id)) || 0), 0)
      : perOffering.get(String(o._id)) || 0]));
    const sheetOf = new Map(sheets.map((s) => [`${s.offeringId}|${isoDay(s.date)}`, s]));
    const byId = new Map(offerings.map((o) => [String(o._id), o]));
    const classes = [];
    const missing = [];
    for (const s of schedules) {
      const o = byId.get(String(s.offeringId));
      if (!o) continue;
      if (ca.meetingDates(s, o.semesterId, date, date, off).length) {
        const sheet = sheetOf.get(`${o._id}|${isoDay(date)}`);
        classes.push({
          kind: 'regular', offering: offeringView(o), date: isoDay(date), startMin: s.startMin, endMin: s.endMin, time: `${clock(s.startMin)}–${clock(s.endMin)}`,
          room: s.roomId?.roomNumber || '', enrolled: enrolled.get(String(o._id)) || 0, classNo: weekOf(o.semesterId, date),
          register: sheet ? { status: sheet.status, counts: countBy(sheet.records) } : null,
        });
      }
      // Registers not submitted in the last 14 days (up to today).
      for (const d of ca.meetingDates(s, o.semesterId, new Date(today.getTime() - 13 * DAY_MS), today, off)) {
        const sheet = sheetOf.get(`${o._id}|${isoDay(d)}`);
        if (sheet?.status !== 'Submitted') missing.push({ offering: offeringView(o), date: isoDay(d), time: `${clock(s.startMin)}–${clock(s.endMin)}`, draft: !!sheet });
      }
    }
    for (const m of makeups) {
      const o = byId.get(String(m.offeringId)) || offerings.find((x) => groups.get(String(x._id)).includes(String(m.offeringId)));
      if (!o) continue;
      classes.push({
        kind: 'makeup', sessionId: m._id, offering: offeringView(o), date: isoDay(m.date), startMin: m.startMin, endMin: m.endMin, time: `${clock(m.startMin)}–${clock(m.endMin)}`,
        room: m.roomId?.roomNumber || '', enrolled: enrolled.get(String(o._id)) || 0, status: m.status,
        register: m.attendanceTakenAt ? { status: 'Submitted', counts: countBy(m.attendance || []) } : null,
      });
    }
    classes.sort((a, b) => a.startMin - b.startMin);
    missing.sort((a, b) => b.date.localeCompare(a.date));
    res.json({
      date: isoDay(date), day: DAY_NAMES[date.getUTCDay()], today: isoDay(today), classes, missing,
      offerings: offerings.map(offeringView), policy: await ca.policy(),
    });
  } catch (err) { next(err); }
}

/* ───────── Register of one meeting ───────── */

async function getSheet(req, res, next) {
  try {
    const me = req.authUser;
    const offering = await loadOffering(req.query.offeringId);
    if (!offering) return fail(res, 404, 'Course offering not found', 'NOT_FOUND');
    const access = accessTo(me, offering);
    if (!access) return fail(res, 404, 'Course offering not found', 'NOT_FOUND');
    const date = parseDate(req.query.date, todayUTC());
    if (!date) return fail(res, 400, 'date: must be a date', 'VALIDATION_ERROR');
    const [sheet, meeting] = await Promise.all([
      ClassAttendance.findOne({ offeringId: offering._id, date }).populate('takenBy', 'name').populate('overrides.by', 'name').lean(),
      ca.meetingOn(offering, date),
    ]);
    if (meeting.code && !sheet) return fail(res, 409, meeting.error, meeting.code);
    const roster = await ca.rosterOf(offering._id);
    const [leaves, checkedIn] = await Promise.all([ca.approvedLeaves(roster.map((s) => s._id), date, date), checkInsOn(offering, date)]);
    const rows = registerRows(roster, sheet, ca.leaveIndex(leaves), date, checkedIn);
    const today = todayUTC();
    const schedule = meeting.schedule;
    let blocked = null;
    if (date > today) blocked = { code: 'TOO_EARLY', error: 'Attendance opens on the day of the class' };
    else if (!LIVE.includes(offering.status)) blocked = { code: 'INVALID_STATE', error: `This course is ${offering.status.toLowerCase()}` };
    else if (meeting.code) blocked = { code: meeting.code, error: meeting.error };
    res.json({
      offering: offeringView(offering), date: isoDay(date), day: DAY_NAMES[date.getUTCDay()], classNo: meeting.classNo || null,
      meeting: schedule ? { startMin: schedule.startMin, endMin: schedule.endMin, time: `${clock(schedule.startMin)}–${clock(schedule.endMin)}`, room: schedule.roomId?.roomNumber || '' } : null,
      register: sheet ? { _id: sheet._id, status: sheet.status, submittedAt: sheet.submittedAt, takenBy: sheet.takenBy?.name || '', updatedAt: sheet.updatedAt,
        overrides: (sheet.overrides || []).map((x) => ({ ...x, by: x.by?.name || '', student: roster.find((s) => String(s._id) === String(x.studentId))?.name || '' })) } : null,
      rows, counts: countBy(rows), enrolled: roster.length,
      canEdit: access === 'teacher' && !blocked, blocked, canOverride: isSuperAdmin(me), policy: await ca.policy(),
    });
  } catch (err) { next(err); }
}

async function saveSheet(req, res, next) {
  try {
    const me = req.authUser;
    const offering = await loadOffering(req.body.offeringId);
    if (!offering || accessTo(me, offering) !== 'teacher') return fail(res, 404, 'Course offering not found', 'NOT_FOUND');
    const date = parseDate(req.body.date);
    if (!date) return fail(res, 400, 'date: must be a date', 'VALIDATION_ERROR');
    const out = await writeRegister({ me, offering, date, records: req.body.records || [], submit: !!req.body.submit });
    if (out.error) return fail(res, ...out.error);
    res.json(out.result);
  } catch (err) { next(err); }
}

/**
 * Validates and saves the register of one offering's meeting. The caller has checked that `me` may mark it (the
 * offering's teacher, or a teacher of its merged class). `dryRun` only validates.
 * Returns { error: [status, message, code, extra] } or { result }.
 */
async function writeRegister({ me, offering, date, records, submit: wantSubmit, dryRun = false }) {
  const bad = (status, error, code, extra = {}) => ({ error: [status, error, code, extra] });
  {
    if (!LIVE.includes(offering.status)) return { error: [409, `This course is ${offering.status.toLowerCase()}`, 'INVALID_STATE'] };
    if (date > todayUTC()) return { error: [409, 'Attendance opens on the day of the class', 'TOO_EARLY'] };
    const meeting = await ca.meetingOn(offering, date);
    if (meeting.code) return { error: [409, meeting.error, meeting.code] };

    const ids = records.map((r) => String(r.studentId));
    if (new Set(ids).size !== ids.length) return bad(400, 'A student appears twice', 'DUPLICATE_STUDENT');
    const roster = await ca.rosterOf(offering._id);
    const onRoster = new Set(roster.map((s) => String(s._id)));
    if (ids.some((id) => !onRoster.has(id))) return bad(400, 'Only students enrolled in this course can be marked', 'NOT_ENROLLED');

    const sheet = await ClassAttendance.findOne({ offeringId: offering._id, date });
    const leaveOn = ca.leaveIndex(await ca.approvedLeaves(roster.map((s) => s._id), date, date));
    const existing = new Map((sheet?.records || []).map((r) => [String(r.studentId), r]));
    const locked = new Map();
    for (const st of roster) {
      const id = String(st._id);
      const r = existing.get(id);
      if (r?.source === 'override') locked.set(id, { status: r.status, keep: r.toObject ? r.toObject() : r });
      else {
        const leave = leaveOn(st._id, date);
        if (leave) locked.set(id, { status: 'Approved Leave', keep: { studentId: st._id, status: 'Approved Leave', source: 'leave', leaveId: leave._id, markedAt: r?.markedAt || new Date() } });
      }
    }
    for (const r of records) {
      const lock = locked.get(String(r.studentId));
      if (lock && r.status !== lock.status) {
        return bad(400, lock.keep.source === 'override'
          ? 'A Super Admin set this student\'s attendance; it cannot be changed here'
          : 'This student has approved leave for this day; only a Super Admin can change it', 'LEAVE_LOCKED', { studentId: r.studentId });
      }
      if (!lock && r.status === 'Approved Leave') return bad(400, 'Approved Leave comes from an approved leave application and cannot be set by hand', 'LEAVE_LOCKED', { studentId: r.studentId });
    }
    const merged = new Map();
    for (const [id, r] of existing) if (onRoster.has(id) && r.source === 'teacher' && !locked.has(id)) merged.set(id, r.toObject ? r.toObject() : r);
    for (const r of records) if (!locked.has(String(r.studentId))) merged.set(String(r.studentId), { studentId: r.studentId, status: r.status, source: 'teacher', markedAt: new Date() });
    for (const [id, l] of locked) merged.set(id, l.keep);

    const submit = !!wantSubmit || sheet?.status === 'Submitted';
    if (submit) {
      const missing = roster.filter((s) => !merged.has(String(s._id)));
      if (missing.length) return bad(400, `Mark every student before submitting (${missing.length} not marked)`, 'INCOMPLETE', { missing: missing.map((s) => s._id) });
    }
    if (dryRun) return { result: { ok: true } };
    const doc = sheet || new ClassAttendance({
      offeringId: offering._id, semesterId: offering.semesterId?._id || offering.semesterId, scheduleId: meeting.schedule._id, date,
      startMin: meeting.schedule.startMin, endMin: meeting.schedule.endMin, roomId: meeting.schedule.roomId?._id || null,
    });
    doc.records = [...merged.values()];
    doc.takenBy = me._id;
    if (submit) {
      if (doc.status !== 'Submitted') doc.submittedAt = new Date();
      doc.status = 'Submitted';
    }
    await doc.save();
    return { result: { register: { _id: doc._id, status: doc.status, submittedAt: doc.submittedAt }, counts: countBy(doc.records), marked: doc.records.length, enrolled: roster.length } };
  }
}

/* ───────── Super Admin override ───────── */

async function override(req, res, next) {
  try {
    const me = req.authUser;
    if (!isSuperAdmin(me)) return fail(res, 403, 'Only a Super Admin can override attendance', 'MISSING_PERMISSION');
    const { kind = 'regular', studentId, status, reason } = req.body;
    let offering;
    let target;
    let from = '';
    let dateText = '';
    if (kind === 'makeup') {
      target = mongoose.isValidObjectId(req.body.sessionId) ? await MakeupSession.findById(req.body.sessionId) : null;
      if (!target || target.status === 'Cancelled') return fail(res, 404, 'Makeup session not found', 'NOT_FOUND');
      offering = await loadOffering(target.offeringId);
      dateText = isoDay(target.date);
    } else {
      offering = await loadOffering(req.body.offeringId);
      if (!offering) return fail(res, 404, 'Course offering not found', 'NOT_FOUND');
      const date = parseDate(req.body.date);
      if (!date) return fail(res, 400, 'date: must be a date', 'VALIDATION_ERROR');
      if (date > todayUTC()) return fail(res, 409, 'This class has not happened yet', 'TOO_EARLY');
      target = await ClassAttendance.findOne({ offeringId: offering._id, date });
      if (!target) {
        const meeting = await ca.meetingOn(offering, date);
        if (meeting.code) return fail(res, 409, meeting.error, meeting.code);
        target = new ClassAttendance({ offeringId: offering._id, semesterId: offering.semesterId?._id || offering.semesterId, scheduleId: meeting.schedule._id, date, startMin: meeting.schedule.startMin, endMin: meeting.schedule.endMin, roomId: meeting.schedule.roomId?._id || null });
      }
      dateText = isoDay(date);
    }
    const roster = await ca.rosterOf(offering._id);
    const student = roster.find((s) => String(s._id) === String(studentId));
    if (!student) return fail(res, 400, 'This student is not enrolled in the course', 'NOT_ENROLLED');
    const list = kind === 'makeup' ? target.attendance : target.records;
    const i = list.findIndex((r) => String(r.studentId) === String(studentId));
    from = i >= 0 ? list[i].status : '';
    const row = { studentId, status, source: 'override', leaveId: i >= 0 ? list[i].leaveId : null, overriddenBy: me._id, overrideReason: reason, ...(kind === 'makeup' ? {} : { markedAt: new Date() }) };
    if (i >= 0) list.set(i, row);
    else list.push(row);
    if (kind !== 'makeup') target.overrides.push({ studentId, from, to: status, reason, by: me._id });
    await target.save();
    const io = req.app.get('io');
    const msg = { type: 'attendance', title: 'Attendance changed by the Super Admin', body: `${labelOf(offering)} on ${dateText}: ${student.name} ${from ? `${from} → ` : ''}${status}. ${reason}` };
    notify(io, [offering.teacherId?._id].filter(Boolean), { ...msg, link: '/teacher/attendance' });
    notify(io, [student._id], { ...msg, link: '/student/attendance' });
    res.json({ ok: true, from, to: status });
  } catch (err) { next(err); }
}

/* ───────── Per-course summary ───────── */

async function offeringSummary(req, res, next) {
  try {
    const offering = await loadOffering(req.params.id);
    if (!offering || !accessTo(req.authUser, offering)) return fail(res, 404, 'Course offering not found', 'NOT_FOUND');
    const [roster, entries, p, sheets, makeups] = await Promise.all([
      ca.rosterOf(offering._id), ca.entriesFor([offering._id]), ca.policy(),
      ClassAttendance.find({ offeringId: offering._id }).select('date status records.status submittedAt startMin endMin').sort({ date: -1 }).lean(),
      MakeupSession.find({ offeringId: t({ $in: await groupIds([offering._id]) }), status: t({ $ne: 'Cancelled' }) }).select('date status attendance.status attendanceTakenAt startMin endMin').sort({ date: -1 }).lean(),
    ]);
    const per = ca.summarize(entries, (e) => e.studentId);
    const students = roster.map((st) => ({ ...st, ...ca.withPercent(per.get(String(st._id)) || ca.emptyCounts(), p) }));
    const checkinDays = [...new Set(entries.filter((e) => e.kind === 'checkin').map((e) => isoDay(e.date)))];
    const history = [
      ...sheets.map((s) => ({ kind: 'regular', date: isoDay(s.date), time: s.startMin != null ? `${clock(s.startMin)}–${clock(s.endMin)}` : '', status: s.status, counts: countBy(s.records) })),
      ...makeups.map((m) => ({ kind: 'makeup', date: isoDay(m.date), time: `${clock(m.startMin)}–${clock(m.endMin)}`, status: m.attendanceTakenAt ? 'Submitted' : m.status === 'Scheduled' ? 'Not taken' : m.status, counts: countBy(m.attendance || []) })),
      ...checkinDays.map((d) => ({ kind: 'checkin', date: d, time: '', status: 'Code check-in', counts: countBy(entries.filter((e) => e.kind === 'checkin' && isoDay(e.date) === d)) })),
    ].sort((a, b) => b.date.localeCompare(a.date));
    if (['csv', 'xlsx'].includes(req.query.format)) {
      return sendCsv(res, `attendance-${offering.offeringId || offering._id}.csv`, ['Registration no', 'Student', 'Email', 'Held', 'Present', 'Late', 'Absent', 'Approved leave', 'Attendance %', 'Short'],
        students.map((s) => [s.registrationNo, s.name, s.email, s.held, s.present, s.late, s.absent, s.leave, s.percent ?? '', s.short ? 'Yes' : '']));
    }
    res.json({ offering: offeringView(offering), students, history, policy: p, shortCount: students.filter((s) => s.short).length });
  } catch (err) { next(err); }
}

/* ───────── Student ───────── */

async function myAttendance(req, res, next) {
  try {
    const sid = String(req.authUser._id);
    const enr = await CourseEnrollment.find({ studentId: sid, status: t({ $in: ['Enrolled', 'Completed'] }) }).select('offeringId status').lean();
    let offerings = await CourseOffering.find({ _id: t({ $in: enr.map((e) => e.offeringId) }) }).populate(OFFERING_POP).lean();
    const semesters = [...new Map(offerings.filter((o) => o.semesterId).map((o) => [String(o.semesterId._id), { _id: o.semesterId._id, name: o.semesterId.name, status: o.semesterId.status, startDate: o.semesterId.startDate }])).values()]
      .sort((a, b) => new Date(b.startDate) - new Date(a.startDate));
    if (req.query.semesterId) offerings = offerings.filter((o) => String(o.semesterId?._id) === req.query.semesterId);
    const [entries, p, leaves] = await Promise.all([
      ca.entriesFor(offerings.map((o) => o._id), { studentIds: [sid] }), ca.policy(), ca.approvedLeaves([sid]),
    ]);
    const byId = new Map(offerings.map((o) => [String(o._id), o]));
    const per = ca.summarize(entries, (e) => e.offeringId);
    const subjects = offerings.map((o) => ({ ...offeringView(o), ...ca.withPercent(per.get(String(o._id)) || ca.emptyCounts(), p) }))
      .sort((a, b) => a.code.localeCompare(b.code));
    const months = [...ca.summarize(entries, (e) => monthOf(e.date)).entries()].map(([month, c]) => ({ month, ...ca.withPercent(c, p) })).sort((a, b) => b.month.localeCompare(a.month));
    const leaveOn = ca.leaveIndex(leaves);
    const log = entries.map((e) => ({
      date: isoDay(e.date), kind: e.kind, status: e.status, course: labelOf(byId.get(e.offeringId)), offeringId: e.offeringId,
      leave: e.status === 'Approved Leave' ? ca.leaveInfo(leaveOn(sid, e.date)) : null,
    })).sort((a, b) => b.date.localeCompare(a.date));
    const overall = ca.withPercent(entries.reduce((c, e) => ca.addStatus(c, e.status), ca.emptyCounts()), p);
    res.json({
      policy: p, semesters, overall, subjects, months, log: log.slice(0, 400),
      leaves: leaves.map((l) => ({ ...ca.leaveInfo(l), impact: l.leaveImpact || null, approvedAt: l.decidedAt })).sort((a, b) => b.from.localeCompare(a.from)),
    });
  } catch (err) { next(err); }
}

/* ───────── Office reports ───────── */

async function scopedOfferings(user, q, statuses = ['Planned', 'Active', 'Completed']) {
  const f = { status: t({ $in: statuses }) };
  if (q.semesterId) f.semesterId = q.semesterId;
  if (q.offeringId) f._id = q.offeringId;
  if (q.programId) f.programId = q.programId;
  if (q.teacherId) f.teacherId = q.teacherId;
  if (q.sectionId) f.$or = [{ sectionId: q.sectionId }, { sectionIds: q.sectionId }];
  let rows = await CourseOffering.find(f).populate(OFFERING_POP).lean();
  if (q.departmentId) rows = rows.filter((o) => deptsOf(o).includes(q.departmentId));
  return rows.filter((o) => offeringInScope(user, o));
}

function monthRange(m) {
  const key = /^\d{4}-\d{2}$/.test(m || '') ? m : isoDay(todayUTC()).slice(0, 7);
  const from = dayDate(`${key}-01`);
  const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 0));
  return { key, from, to };
}

async function studentRows(entries, p) {
  const per = ca.summarize(entries, (e) => e.studentId);
  const perSubject = ca.summarize(entries, (e) => `${e.studentId}|${e.offeringId}`);
  const users = await User.find({ _id: t({ $in: [...per.keys()] }) }).select('name email registrationNo').lean();
  return users.map((u) => {
    const id = String(u._id);
    const shortIn = [...perSubject.entries()].filter(([k, c]) => k.startsWith(`${id}|`) && ca.withPercent(c, p).short).length;
    return { _id: u._id, name: u.name, email: u.email, registrationNo: u.registrationNo || '', ...ca.withPercent(per.get(id), p), shortSubjects: shortIn };
  }).sort((a, b) => (a.percent ?? 101) - (b.percent ?? 101) || a.name.localeCompare(b.name));
}

async function report(req, res, next) {
  try {
    const me = req.authUser;
    if (!seesReports(me)) return fail(res, 403, 'You cannot view attendance reports', 'MISSING_PERMISSION');
    const view = req.query.view || 'daily';
    const p = await ca.policy();
    const csv = ['csv', 'xlsx'].includes(req.query.format);
    const today = todayUTC();

    if (view === 'daily') {
      const date = parseDate(req.query.date, today);
      if (!date) return fail(res, 400, 'date: must be a date', 'VALIDATION_ERROR');
      const offerings = await scopedOfferings(me, req.query, LIVE);
      const ids = offerings.map((o) => o._id);
      const [schedules, sheets, makeups, enrolledAgg] = await Promise.all([
        ClassSchedule.find({ offeringId: t({ $in: ids }), ...ClassSchedule.visible() }).populate('roomId', 'roomNumber').lean(),
        ClassAttendance.find({ offeringId: t({ $in: ids }), date }).select('offeringId status records.status').lean(),
        MakeupSession.find({ offeringId: t({ $in: ids }), date, status: t({ $ne: 'Cancelled' }) }).populate('roomId', 'roomNumber').lean(),
        CourseEnrollment.aggregate([{ $match: { offeringId: { $in: ids }, status: { $in: ['Enrolled', 'Completed'] } } }, { $group: { _id: '$offeringId', n: { $sum: 1 } } }]),
      ]);
      const enrolled = new Map(enrolledAgg.map((r) => [String(r._id), r.n]));
      const sheetOf = new Map(sheets.map((s) => [String(s.offeringId), s]));
      const byId = new Map(offerings.map((o) => [String(o._id), o]));
      const items = [];
      const off = await offDates(ids);
      for (const s of schedules) {
        const o = byId.get(String(s.offeringId));
        if (!o || !ca.meetingDates(s, o.semesterId, date, date, off).length) continue;
        const sheet = sheetOf.get(String(o._id));
        items.push({ kind: 'regular', offering: offeringView(o), startMin: s.startMin, time: `${clock(s.startMin)}–${clock(s.endMin)}`, room: s.roomId?.roomNumber || '', enrolled: enrolled.get(String(o._id)) || 0,
          register: sheet ? sheet.status : 'Not taken', counts: countBy(sheet?.records || []) });
      }
      for (const m of makeups) {
        const o = byId.get(String(m.offeringId));
        items.push({ kind: 'makeup', sessionId: m._id, offering: offeringView(o), startMin: m.startMin, time: `${clock(m.startMin)}–${clock(m.endMin)}`, room: m.roomId?.roomNumber || '', enrolled: enrolled.get(String(o._id)) || 0,
          register: m.attendanceTakenAt ? 'Submitted' : 'Not taken', counts: countBy(m.attendance || []) });
      }
      items.sort((a, b) => a.startMin - b.startMin || a.offering.label.localeCompare(b.offering.label));
      const sum = (k) => items.reduce((n, i) => n + (i.counts[k] || 0), 0);
      const summary = { classes: items.length, submitted: items.filter((i) => i.register === 'Submitted').length, notTaken: items.filter((i) => i.register !== 'Submitted').length,
        present: sum('Present'), late: sum('Late'), absent: sum('Absent'), leave: sum('Approved Leave') };
      if (csv) {
        return sendCsv(res, `attendance-daily-${isoDay(date)}.csv`, ['Time', 'Type', 'Course', 'Sections', 'Teacher', 'Room', 'Enrolled', 'Register', 'Present', 'Late', 'Absent', 'Approved leave'],
          items.map((i) => [i.time, i.kind === 'makeup' ? 'MAKEUP CLASS' : 'Regular', i.offering.label, i.offering.sections.join(' + '), i.offering.teacher?.name || '', i.room, i.enrolled, i.register, i.counts.Present || 0, i.counts.Late || 0, i.counts.Absent || 0, i.counts['Approved Leave'] || 0]));
      }
      return res.json({ view, date: isoDay(date), day: DAY_NAMES[date.getUTCDay()], items, summary, policy: p });
    }

    if (view === 'subject') {
      const from = parseDate(req.query.from);
      const to = parseDate(req.query.to);
      const offerings = await scopedOfferings(me, req.query);
      const entries = await ca.entriesFor(offerings.map((o) => o._id), { from, to });
      const per = ca.summarize(entries, (e) => e.offeringId);
      const perStudent = ca.summarize(entries, (e) => `${e.offeringId}|${e.studentId}`);
      const sessions = new Map();
      for (const e of entries) {
        if (!sessions.has(e.offeringId)) sessions.set(e.offeringId, new Set());
        sessions.get(e.offeringId).add(`${e.kind}|${isoDay(e.date)}`);
      }
      const items = offerings.map((o) => {
        const id = String(o._id);
        const students = [...perStudent.entries()].filter(([k]) => k.startsWith(`${id}|`)).map(([, c]) => ca.withPercent(c, p));
        return { offering: offeringView(o), classesHeld: sessions.get(id)?.size || 0, students: students.length, short: students.filter((s) => s.short).length, ...ca.withPercent(per.get(id) || ca.emptyCounts(), p) };
      }).sort((a, b) => a.offering.label.localeCompare(b.offering.label));
      if (csv) {
        return sendCsv(res, 'attendance-subject-wise.csv', ['Course', 'Offering', 'Sections', 'Teacher', 'Classes held', 'Students', 'Present', 'Late', 'Absent', 'Approved leave', 'Average %', 'Short students'],
          items.map((i) => [i.offering.label, i.offering.offeringId, i.offering.sections.join(' + '), i.offering.teacher?.name || '', i.classesHeld, i.students, i.present, i.late, i.absent, i.leave, i.percent ?? '', i.short]));
      }
      return res.json({ view, items, policy: p });
    }

    if (view === 'monthly' || view === 'semester') {
      let from = null;
      let to = null;
      let label;
      const q = { ...req.query };
      if (view === 'monthly') {
        const m = monthRange(req.query.month);
        ({ from, to } = m);
        label = m.key;
      } else {
        if (!q.semesterId) q.semesterId = String((await currentSemesters())[0]?._id || '');
        if (!q.semesterId) return res.json({ view, items: [], policy: p, label: '' });
        label = (await Semester.findById(q.semesterId).select('name').lean())?.name || '';
      }
      const offerings = await scopedOfferings(me, q);
      const entries = await ca.entriesFor(offerings.map((o) => o._id), { from, to });
      const items = await studentRows(entries, p);
      if (csv) {
        return sendCsv(res, `attendance-${view}-${label.replace(/[^\w-]+/g, '_') || 'report'}.csv`, ['Registration no', 'Student', 'Email', 'Held', 'Present', 'Late', 'Absent', 'Approved leave', 'Attendance %', 'Short in (subjects)'],
          items.map((s) => [s.registrationNo, s.name, s.email, s.held, s.present, s.late, s.absent, s.leave, s.percent ?? '', s.shortSubjects]));
      }
      return res.json({ view, label, semesterId: q.semesterId || null, items, policy: p });
    }

    if (view === 'teachers') {
      const m = monthRange(req.query.month);
      const end = m.to < today ? m.to : today;
      const offerings = await scopedOfferings(me, req.query, ['Planned', 'Active', 'Completed']);
      const ids = offerings.map((o) => o._id);
      const [schedules, sheets, makeups] = await Promise.all([
        ClassSchedule.find({ offeringId: t({ $in: ids }), ...ClassSchedule.visible() }).lean(),
        ClassAttendance.find({ offeringId: t({ $in: ids }), status: 'Submitted', date: t({ $gte: m.from, $lte: end }) }).select('offeringId date').lean(),
        MakeupSession.find({ offeringId: t({ $in: ids }), status: t({ $ne: 'Cancelled' }), date: t({ $gte: m.from, $lte: end }) }).select('offeringId attendanceTakenAt').lean(),
      ]);
      const off = await offDates(ids);
      const submitted = new Set(sheets.map((s) => `${s.offeringId}|${isoDay(s.date)}`));
      const byId = new Map(offerings.map((o) => [String(o._id), o]));
      const per = new Map();
      const row = (o) => {
        const k = String(o.teacherId?._id || 'none');
        if (!per.has(k)) per.set(k, { teacher: o.teacherId ? { _id: o.teacherId._id, name: o.teacherId.name, email: o.teacherId.email } : { name: 'Not allocated' }, courses: new Set(), scheduled: 0, taken: 0, makeups: 0, makeupsTaken: 0 });
        return per.get(k);
      };
      for (const s of schedules) {
        const o = byId.get(String(s.offeringId));
        if (!o || end < m.from) continue;
        const r = row(o);
        r.courses.add(String(o._id));
        for (const d of ca.meetingDates(s, o.semesterId, m.from, end, off)) {
          r.scheduled += 1;
          if (submitted.has(`${o._id}|${isoDay(d)}`)) r.taken += 1;
        }
      }
      for (const mk of makeups) {
        const o = byId.get(String(mk.offeringId));
        if (!o) continue;
        const r = row(o);
        r.makeups += 1;
        if (mk.attendanceTakenAt) r.makeupsTaken += 1;
      }
      const items = [...per.values()].map((r) => ({ ...r, courses: r.courses.size, missing: r.scheduled - r.taken, compliance: r.scheduled ? Math.round((r.taken / r.scheduled) * 1000) / 10 : null }))
        .sort((a, b) => (a.compliance ?? 101) - (b.compliance ?? 101));
      if (csv) {
        return sendCsv(res, `teacher-attendance-registers-${m.key}.csv`, ['Teacher', 'Email', 'Courses', 'Classes scheduled', 'Registers submitted', 'Missing', 'Compliance %', 'Makeup classes', 'Makeup registers'],
          items.map((i) => [i.teacher.name, i.teacher.email || '', i.courses, i.scheduled, i.taken, i.missing, i.compliance ?? '', i.makeups, i.makeupsTaken]));
      }
      return res.json({ view, month: m.key, items, policy: p });
    }
    return fail(res, 400, 'view: must be daily, subject, monthly, semester or teachers', 'VALIDATION_ERROR');
  } catch (err) { next(err); }
}

/** Filter options for the office report. */
async function reportOptions(req, res, next) {
  try {
    const me = req.authUser;
    if (!seesReports(me)) return fail(res, 403, 'You cannot view attendance reports', 'MISSING_PERMISSION');
    const offerings = await scopedOfferings(me, {});
    const semesters = [...new Map(offerings.filter((o) => o.semesterId).map((o) => [String(o.semesterId._id), { _id: o.semesterId._id, name: o.semesterId.name, status: o.semesterId.status }])).values()];
    const current = (await currentSemesters()).map((s) => String(s._id));
    res.json({
      semesters, currentSemesterIds: current,
      offerings: offerings.map(offeringView).sort((a, b) => a.label.localeCompare(b.label)),
      canOverride: isSuperAdmin(me), policy: await ca.policy(),
    });
  } catch (err) { next(err); }
}

module.exports = {
  myClasses, getSheet, saveSheet, override, offeringSummary, myAttendance, report, reportOptions, scopedOfferings, offeringView,
  writeRegister, registerRows, checkInsOn, countBy, loadOffering, OFFERING_POP,
};
