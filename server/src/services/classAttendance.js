/**
 * Official class attendance (spec v2 Phase 10): registers, approved-leave integration and percentages.
 *
 * Sources of a student's attendance in an academic offering:
 *  - Submitted registers of its regular class (ClassAttendance), one per meeting date;
 *  - makeup sessions whose attendance was taken (MakeupSession.attendance);
 *  - live code check-ins of the linked LMS course (Attendance) on dates WITHOUT a submitted register, so teachers
 *    who only use the check-in code still produce attendance; the register wins when both exist.
 * Percent = (Present + Late × late weight [+ Approved Leave when the policy says Present]) /
 *           (held [− Approved Leave when the policy says Excused]), from System Settings.
 */
const mongoose = require('mongoose');
const ClassAttendance = require('../models/ClassAttendance');
const ClassSchedule = require('../models/ClassSchedule');
const MakeupSession = require('../models/MakeupSession');
const CourseOffering = require('../models/CourseOffering');
const CourseEnrollment = require('../models/CourseEnrollment');
const Application = require('../models/Application');
const Attendance = require('../models/Attendance');
const Semester = require('../models/Semester');
const MergedClass = require('../models/MergedClass');
const { getSettings } = require('./settings');
const { dayDate, isoDay, noClass, weekOf, DAY_MS } = require('./termPlan');
const { offDates, classGroups } = require('./missedClasses');
const { DAY_NAMES } = require('../constants/timetable');

const t = mongoose.trusted;
const MAX_LEAVE_DAYS = 120;
const LIVE_OFFERING = ['Planned', 'Active'];

/* ───────── Policy and counting ───────── */

function policyOf(s) {
  return { threshold: s?.attendanceThreshold ?? 75, lateWeight: s?.attendanceLateWeight ?? 100, leave: s?.attendanceLeavePolicy || 'Excused' };
}
const policy = async () => policyOf(await getSettings());

const emptyCounts = () => ({ held: 0, present: 0, late: 0, absent: 0, leave: 0 });
function addStatus(c, status) {
  c.held += 1;
  if (status === 'Present') c.present += 1;
  else if (status === 'Late') c.late += 1;
  else if (status === 'Absent') c.absent += 1;
  else if (status === 'Approved Leave') c.leave += 1;
  return c;
}
/** Weighted attended (num) and counted classes (den) under the policy. */
function ratioOf(c, p) {
  let num = c.present + c.late * (p.lateWeight / 100);
  let den = c.held;
  if (p.leave === 'Excused') den -= c.leave;
  else if (p.leave === 'Present') num += c.leave;
  return { num, den };
}
function percentOf(c, p) {
  const { num, den } = ratioOf(c, p);
  return den > 0 ? Math.round((num / den) * 1000) / 10 : null;
}
/** Counts + attended (Present + Late), percent and the shortage flag. */
function withPercent(c, p) {
  const percent = percentOf(c, p);
  return { ...c, attended: c.present + c.late, percent, short: percent !== null && percent < p.threshold };
}
/** Map key -> counts for a list of entries. */
function summarize(entries, keyFn) {
  const m = new Map();
  for (const e of entries) {
    const k = keyFn(e);
    if (!m.has(k)) m.set(k, emptyCounts());
    addStatus(m.get(k), e.status);
  }
  return m;
}

/* ───────── Leave ───────── */

/** Approved leave applications of these students that overlap [from, to]. */
async function approvedLeaves(studentIds, from = null, to = null) {
  const ids = [...new Set(studentIds.map(String))];
  if (!ids.length) return [];
  const q = { type: 'Leave', status: 'Approved', studentId: t({ $in: ids }) };
  if (to) q.fromDate = t({ $lt: new Date(to.getTime() + DAY_MS) });
  if (from) q.toDate = t({ $gte: from });
  return Application.find(q).select('applicationNo studentId fromDate toDate leaveType leaveReason subject details leaveImpact decidedAt').lean();
}
/** (studentId, date) -> the approved leave covering that day, or null. */
function leaveIndex(leaves) {
  const by = new Map();
  for (const l of leaves) {
    const k = String(l.studentId);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(l);
  }
  return (studentId, date) => {
    const key = isoDay(date);
    return (by.get(String(studentId)) || []).find((l) => isoDay(l.fromDate) <= key && key <= isoDay(l.toDate)) || null;
  };
}
const leaveInfo = (l) => (l ? { _id: l._id, applicationNo: l.applicationNo, type: l.leaveType || 'Leave', reason: l.leaveReason || l.subject, details: l.details, from: isoDay(l.fromDate), to: isoDay(l.toDate) } : null);

/* ───────── Roster and meetings ───────── */

async function rosterOf(offeringId) {
  const rows = await CourseEnrollment.find({ offeringId, status: t({ $in: ['Enrolled', 'Completed'] }) }).populate('studentId', 'name email registrationNo').lean();
  const seen = new Set();
  return rows.filter((r) => r.studentId && !seen.has(String(r.studentId._id)) && seen.add(String(r.studentId._id)))
    .map((r) => ({ _id: r.studentId._id, name: r.studentId.name, email: r.studentId.email, registrationNo: r.studentId.registrationNo || '' }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Offering whose ClassSchedule a class meets on: its own, or for a member of an active merged class the class's
 * host offering (a merged class has one shared timetable entry). Map offeringId -> schedule-owner offeringId.
 */
async function scheduleOwners(offerings) {
  const out = new Map(offerings.map((o) => [String(o._id), String(o._id)]));
  const mergedIds = [...new Set(offerings.filter((o) => o.mergedClassId).map((o) => String(o.mergedClassId._id || o.mergedClassId)))];
  if (!mergedIds.length) return out;
  const classes = await MergedClass.find({ _id: t({ $in: mergedIds }), status: 'Active' }).select('hostOfferingId').lean();
  const hostOf = new Map(classes.map((m) => [String(m._id), String(m.hostOfferingId)]));
  for (const o of offerings) {
    const host = o.mergedClassId && hostOf.get(String(o.mergedClassId._id || o.mergedClassId));
    if (host) out.set(String(o._id), host);
  }
  return out;
}

/** Is `date` a meeting of the offering's regular class? { schedule, semester } or { code, error }. */
async function meetingOn(offering, date) {
  const owner = (await scheduleOwners([offering])).get(String(offering._id));
  const schedule = await ClassSchedule.findOne({ offeringId: owner, ...ClassSchedule.visible() }).populate('roomId', 'roomNumber').lean();
  if (!schedule) return { code: 'NOT_SCHEDULED', error: 'This course has no regular class on the timetable yet' };
  const semester = offering.semesterId?.startDate ? offering.semesterId : await Semester.findById(offering.semesterId).lean();
  if (date.getUTCDay() !== schedule.day) return { code: 'NOT_A_CLASS_DAY', error: `This class meets on ${DAY_NAMES[schedule.day]}s`, schedule };
  if (semester?.startDate && (date < dayDate(semester.startDate) || date > dayDate(semester.endDate))) return { code: 'OUTSIDE_SEMESTER', error: 'This date is outside the semester', schedule };
  const closed = noClass(semester, date);
  if (closed) return { code: closed.outside ? 'OUTSIDE_TEACHING_WEEKS' : 'CLOSED_DAY', error: `No classes: ${closed.type.toLowerCase()} (${closed.name})`, schedule };
  const off = (await offDates([owner])).get(owner).get(isoDay(date));
  if (off) return { code: 'CLASS_CANCELLED', error: `This class was cancelled${off.reason ? ` (${off.reason})` : ''}; its makeup class has its own register`, schedule };
  return { schedule, semester, classNo: weekOf(semester, date) };
}

/**
 * Meeting dates of a weekly schedule between from and to (inclusive): teaching weeks only, no holidays or exam days.
 * `off` = the offDates() map, whose cancelled classes are left out.
 */
function meetingDates(schedule, semester, from, to, off) {
  const cancelled = off?.get(String(schedule.offeringId));
  const out = [];
  let start = dayDate(from);
  let end = dayDate(to);
  if (semester?.startDate && start < dayDate(semester.startDate)) start = dayDate(semester.startDate);
  if (semester?.endDate && end > dayDate(semester.endDate)) end = dayDate(semester.endDate);
  for (let d = start; d <= end; d = new Date(d.getTime() + DAY_MS)) {
    if (d.getUTCDay() === schedule.day && !noClass(semester, d) && !cancelled?.has(isoDay(d))) out.push(d);
  }
  return out;
}

/* ───────── Entries (for every report) ───────── */

/**
 * LMS courses whose code check-ins count for these offerings: Map courseId -> [offeringIds]. Each offering's own
 * course, plus the combined course of every merged class (active or dissolved) the offering was taught in.
 */
async function lmsTargets(offeringIds) {
  const ids = [...new Set(offeringIds.map(String))];
  const out = new Map();
  const add = (courseId, offeringId) => {
    if (!courseId) return;
    const k = String(courseId);
    if (!out.has(k)) out.set(k, []);
    if (!out.get(k).includes(String(offeringId))) out.get(k).push(String(offeringId));
  };
  if (!ids.length) return out;
  const [own, classes] = await Promise.all([
    CourseOffering.find({ _id: t({ $in: ids }), lmsCourseId: t({ $ne: null }) }).select('lmsCourseId').lean(),
    MergedClass.find({ $or: [{ courseOfferingIds: t({ $in: ids }) }, { formerOfferingIds: t({ $in: ids }) }], lmsCourseId: t({ $ne: null }) })
      .select('courseOfferingIds formerOfferingIds lmsCourseId').lean(),
  ]);
  for (const o of own) add(o.lmsCourseId, o._id);
  const wanted = new Set(ids);
  for (const m of classes) {
    for (const o of [...m.courseOfferingIds, ...(m.formerOfferingIds || [])]) if (wanted.has(String(o))) add(m.lmsCourseId, o);
  }
  return out;
}

/**
 * Attendance entries of offerings: { offeringId, studentId, date, kind: regular|makeup|checkin, status }.
 * Options: studentIds (only these students), from / to (UTC-midnight dates, inclusive).
 */
async function entriesFor(offeringIds, { studentIds = null, from = null, to = null } = {}) {
  const ids = [...new Set(offeringIds.map(String))];
  if (!ids.length) return [];
  const range = {};
  if (from) range.$gte = from;
  if (to) range.$lte = to;
  const dateQ = Object.keys(range).length ? { date: t(range) } : {};
  const only = studentIds ? new Set(studentIds.map(String)) : null;
  const keep = (sid) => !only || only.has(String(sid));
  // A makeup class of a merged class is stored once, for the students of every member offering.
  const groups = await classGroups(ids);
  const makeupIds = [...new Set([...groups.values()].flat())];
  const [sheets, makeups, linked] = await Promise.all([
    ClassAttendance.find({ offeringId: t({ $in: ids }), status: 'Submitted', ...dateQ }).select('offeringId date records.studentId records.status').lean(),
    MakeupSession.find({ offeringId: t({ $in: makeupIds }), status: t({ $ne: 'Cancelled' }), attendanceTakenAt: t({ $ne: null }), ...dateQ }).select('offeringId date attendance').lean(),
    lmsTargets(ids),
  ]);
  const out = [];
  for (const s of sheets) {
    for (const r of s.records) if (keep(r.studentId)) out.push({ offeringId: String(s.offeringId), studentId: String(r.studentId), date: s.date, kind: 'regular', status: r.status });
  }
  const wanted = new Set(ids);
  const shared = makeups.length && [...groups.values()].some((g) => g.length > 1)
    ? await CourseEnrollment.find({ offeringId: t({ $in: makeupIds }), status: t({ $in: ['Enrolled', 'Completed'] }) }).select('offeringId studentId').lean() : [];
  const enrolledIn = new Set(shared.map((e) => `${e.offeringId}|${e.studentId}`));
  for (const m of makeups) {
    const id = String(m.offeringId);
    const group = groups.get(id) || [...groups.values()].find((g) => g.includes(id)) || [id];
    for (const r of m.attendance || []) {
      if (!keep(r.studentId)) continue;
      const own = group.length > 1 ? group.find((g) => enrolledIn.has(`${g}|${r.studentId}`)) || id : id;
      if (wanted.has(own)) out.push({ offeringId: own, studentId: String(r.studentId), date: m.date, kind: 'makeup', status: r.status });
    }
  }
  if (linked.size) {
    const lmsQ = { courseId: t({ $in: [...linked.keys()] }) };
    if (from || to) {
      const r = {};
      if (from) r.$gte = from;
      if (to) r.$lt = new Date(to.getTime() + DAY_MS);
      lmsQ.sessionOpenedAt = t(r);
    }
    const registered = new Set(sheets.map((s) => `${s.offeringId}|${isoDay(s.date)}`));
    const sessions = await Attendance.find(lmsQ).select('courseId sessionOpenedAt presentStudents.studentId').lean();
    if (sessions.length) {
      const offs = [...new Set(sessions.flatMap((s) => linked.get(String(s.courseId)) || []))];
      const enr = await CourseEnrollment.find({ offeringId: t({ $in: offs }), status: t({ $in: ['Enrolled', 'Completed'] }) }).select('offeringId studentId').lean();
      const studentsOf = new Map();
      for (const e of enr) {
        if (!keep(e.studentId)) continue;
        const k = String(e.offeringId);
        if (!studentsOf.has(k)) studentsOf.set(k, new Set());
        studentsOf.get(k).add(String(e.studentId));
      }
      const allStudents = [...new Set(enr.map((e) => String(e.studentId)))].filter(keep);
      const leaveOn = leaveIndex(await approvedLeaves(allStudents, from, to));
      for (const s of sessions) {
        const date = dayDate(s.sessionOpenedAt);
        const present = new Set(s.presentStudents.map((p) => String(p.studentId)));
        // A combined (merged class) course's check-in counts for each student against their own offering.
        for (const offeringId of linked.get(String(s.courseId)) || []) {
          if (registered.has(`${offeringId}|${isoDay(date)}`)) continue;
          for (const sid of studentsOf.get(offeringId) || []) {
            const status = present.has(sid) ? 'Present' : leaveOn(sid, date) ? 'Approved Leave' : 'Absent';
            out.push({ offeringId, studentId: sid, date, kind: 'checkin', status });
          }
        }
      }
    }
  }
  return out;
}

/* ───────── Applying an approved leave ───────── */

/** Puts an Approved Leave row for the student on the register of that meeting (creating a Draft register if needed). */
async function markLeaveOnSheet({ offering, schedule, date, studentId, leaveId }) {
  let sheet = await ClassAttendance.findOne({ offeringId: offering._id, date });
  if (!sheet) {
    try {
      sheet = await ClassAttendance.create({
        offeringId: offering._id, semesterId: offering.semesterId?._id || offering.semesterId, scheduleId: schedule._id, date,
        startMin: schedule.startMin, endMin: schedule.endMin, roomId: schedule.roomId?._id || schedule.roomId, status: 'Draft', records: [],
      });
    } catch (err) {
      if (err.code !== 11000) throw err;
      sheet = await ClassAttendance.findOne({ offeringId: offering._id, date });
    }
  }
  const i = sheet.records.findIndex((r) => String(r.studentId) === String(studentId));
  if (i >= 0 && sheet.records[i].source === 'override') return false;
  const row = { studentId, status: 'Approved Leave', source: 'leave', leaveId, markedAt: new Date() };
  if (i >= 0) sheet.records.set(i, row);
  else sheet.records.push(row);
  await sheet.save();
  return true;
}

/**
 * After a leave application is approved: every regular class and makeup session of the student in the leave
 * period gets an Approved Leave row (except rows a Super Admin overrode). Returns what was affected.
 */
async function applyApprovedLeave(app) {
  const from = dayDate(app.fromDate);
  let to = dayDate(app.toDate);
  if (!from || !to || to < from) return { classes: 0, makeups: 0, teacherIds: [], courses: [] };
  if (to - from > MAX_LEAVE_DAYS * DAY_MS) to = new Date(from.getTime() + MAX_LEAVE_DAYS * DAY_MS);
  const offeringIds = await CourseEnrollment.distinct('offeringId', { studentId: app.studentId, status: 'Enrolled' });
  if (!offeringIds.length) return { classes: 0, makeups: 0, teacherIds: [], courses: [] };
  const offerings = await CourseOffering.find({ _id: t({ $in: offeringIds }), status: t({ $in: LIVE_OFFERING }) })
    .select('teacherId semesterId catalogCourseId mergedClassId').populate('semesterId').populate('catalogCourseId', 'code title').lean();
  const owners = await scheduleOwners(offerings);
  const schedules = await ClassSchedule.find({ offeringId: t({ $in: [...new Set(owners.values())] }), ...ClassSchedule.visible() }).lean();
  const byOwner = new Map(schedules.map((s) => [String(s.offeringId), s]));
  const off = await offDates([...owners.values()]);
  const scheduleOf = new Map(offerings.map((o) => [String(o._id), byOwner.get(owners.get(String(o._id)))]).filter(([, s]) => s));
  const teachers = new Set();
  const courses = new Set();
  let classes = 0;
  for (const o of offerings) {
    const s = scheduleOf.get(String(o._id));
    if (!s) continue;
    for (const d of meetingDates(s, o.semesterId, from, to, off)) {
      if (await markLeaveOnSheet({ offering: o, schedule: s, date: d, studentId: app.studentId, leaveId: app._id })) {
        classes += 1;
        if (o.teacherId) teachers.add(String(o.teacherId));
        courses.add(o.catalogCourseId?.code || o.catalogCourseId?.title || '');
      }
    }
  }
  const byId = new Map(offerings.map((o) => [String(o._id), o]));
  const groups = await classGroups(offeringIds);
  const sessions = await MakeupSession.find({ offeringId: t({ $in: [...new Set([...groups.values()].flat())] }), status: t({ $ne: 'Cancelled' }), date: t({ $gte: from, $lte: to }) });
  let makeups = 0;
  for (const m of sessions) {
    const i = m.attendance.findIndex((a) => String(a.studentId) === String(app.studentId));
    if (i >= 0 && m.attendance[i].source === 'override') continue;
    const row = { studentId: app.studentId, status: 'Approved Leave', source: 'leave', leaveId: app._id };
    if (i >= 0) m.attendance.set(i, row);
    else m.attendance.push(row);
    await m.save();
    makeups += 1;
    const o = byId.get(String(m.offeringId)) || byId.get([...groups].find(([, g]) => g.includes(String(m.offeringId)))?.[0]);
    if (o?.teacherId) teachers.add(String(o.teacherId));
  }
  return { classes, makeups, teacherIds: [...teachers], courses: [...courses].filter(Boolean) };
}

module.exports = {
  policy, policyOf, emptyCounts, addStatus, ratioOf, percentOf, withPercent, summarize,
  approvedLeaves, leaveIndex, leaveInfo,
  rosterOf, meetingOn, meetingDates, entriesFor, scheduleOwners, lmsTargets,
  markLeaveOnSheet, applyApprovedLeave,
};
