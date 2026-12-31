/**
 * Teacher attendance (Admin → Attendance → Teachers; brief module 16). Mounted at /api/teacher-attendance.
 * - admin.teacher_attendance.view / .manage: the daily register of active teachers (optionally one department, from the
 *   teacher's faculty–department associations) and the monthly report; manage = mark the day.
 * - A teacher sees only their own month (GET /me).
 * Percent = (Present + Late + ½ Half Day) / (days marked − days on leave).
 */
const mongoose = require('mongoose');
const User = require('../models/User');
const FacultyMember = require('../models/FacultyMember');
const TeacherAttendance = require('../models/TeacherAttendance');
const { dayDate, isoDay, todayUTC } = require('../services/timetable');
const { sendCsv } = require('../services/csv');
const { teacherIdsOf } = require('../services/adminScope');

const t = mongoose.trusted;
const fail = (res, status, error, code) => res.status(status).json({ error, ...(code ? { code } : {}) });
const KEY = { Present: 'present', Late: 'late', 'Half Day': 'halfDay', Absent: 'absent', 'On Leave': 'onLeave' };
const emptyCounts = () => ({ marked: 0, present: 0, late: 0, halfDay: 0, absent: 0, onLeave: 0 });
function finish(c) {
  const den = c.marked - c.onLeave;
  return { ...c, percent: den > 0 ? Math.round(((c.present + c.late + c.halfDay / 2) / den) * 1000) / 10 : null };
}
function monthRange(m) {
  const key = /^\d{4}-\d{2}$/.test(m || '') ? m : isoDay(todayUTC()).slice(0, 7);
  const from = dayDate(`${key}-01`);
  return { key, from, to: new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 0)) };
}

/** Active teachers (optionally of one department) with their employee id and departments; a Dean's own faculty only. */
async function teachers(departmentId, user) {
  const mine = await teacherIdsOf(user);
  const profiles = await FacultyMember.find(departmentId ? { 'facultyDepartmentAssignments.departmentIds': departmentId } : {})
    .select('userId employeeId facultyDepartmentAssignments').populate('facultyDepartmentAssignments.departmentIds', 'name').lean();
  const byUser = new Map(profiles.filter((p) => p.userId).map((p) => [String(p.userId), p]));
  const filter = { role: 'Teacher', status: 'Active' };
  if (departmentId || mine) filter._id = t({ $in: (departmentId ? [...byUser.keys()] : mine).filter((id) => !mine || mine.includes(id)) });
  const users = await User.find(filter).select('name email').sort({ name: 1 }).lean();
  return users.map((u) => {
    const p = byUser.get(String(u._id));
    const departments = (p?.facultyDepartmentAssignments || []).flatMap((a) => a.departmentIds || []).map((d) => d?.name).filter(Boolean);
    return { _id: u._id, name: u.name, email: u.email, employeeId: p?.employeeId || '', departments: [...new Set(departments)] };
  });
}

async function register(req, res, next) {
  try {
    const date = req.query.date ? dayDate(req.query.date) : todayUTC();
    if (!date) return fail(res, 400, 'date: must be a date', 'VALIDATION_ERROR');
    const list = await teachers(req.query.departmentId, req.authUser);
    const recs = await TeacherAttendance.find({ teacherId: t({ $in: list.map((x) => x._id) }), date }).populate('markedBy', 'name').lean();
    const recOf = new Map(recs.map((r) => [String(r.teacherId), r]));
    const rows = list.map((teacher) => {
      const r = recOf.get(String(teacher._id));
      return { teacher, status: r?.status || null, checkIn: r?.checkIn || '', checkOut: r?.checkOut || '', remarks: r?.remarks || '', markedBy: r?.markedBy?.name || '' };
    });
    const counts = rows.reduce((m, r) => (r.status ? { ...m, [r.status]: (m[r.status] || 0) + 1 } : m), {});
    res.json({ date: isoDay(date), rows, counts, future: date > todayUTC() });
  } catch (err) { next(err); }
}

async function saveRegister(req, res, next) {
  try {
    const date = dayDate(req.body.date);
    if (!date) return fail(res, 400, 'date: must be a date', 'VALIDATION_ERROR');
    if (date > todayUTC()) return fail(res, 409, 'Attendance can be marked on the day or afterwards', 'TOO_EARLY');
    const records = req.body.records || [];
    const ids = records.map((r) => String(r.teacherId));
    if (new Set(ids).size !== ids.length) return fail(res, 400, 'A teacher appears twice', 'DUPLICATE_TEACHER');
    const found = await User.countDocuments({ _id: t({ $in: ids }), role: 'Teacher' });
    if (found !== ids.length) return fail(res, 400, 'Unknown teacher', 'NOT_FOUND');
    const ops = records.map((r) => ({
      updateOne: {
        filter: { teacherId: r.teacherId, date },
        update: { $set: { status: r.status, checkIn: r.checkIn || '', checkOut: r.checkOut || '', remarks: r.remarks || '', markedBy: req.user.sub } },
        upsert: true,
      },
    }));
    if (ops.length) await TeacherAttendance.bulkWrite(ops);
    res.json({ ok: true, saved: ops.length });
  } catch (err) { next(err); }
}

async function monthlyReport(req, res, next) {
  try {
    const m = monthRange(req.query.month);
    const list = await teachers(req.query.departmentId, req.authUser);
    const recs = await TeacherAttendance.find({ teacherId: t({ $in: list.map((x) => x._id) }), date: t({ $gte: m.from, $lte: m.to }) }).select('teacherId status').lean();
    const per = new Map();
    for (const r of recs) {
      const k = String(r.teacherId);
      if (!per.has(k)) per.set(k, emptyCounts());
      per.get(k).marked += 1;
      per.get(k)[KEY[r.status]] += 1;
    }
    const items = list.map((teacher) => ({ teacher, ...finish(per.get(String(teacher._id)) || emptyCounts()) }));
    if (['csv', 'xlsx'].includes(req.query.format)) {
      return sendCsv(res, `teacher-attendance-${m.key}.csv`, ['Employee ID', 'Name', 'Departments', 'Days marked', 'Present', 'Late', 'Half day', 'Absent', 'On leave', 'Attendance %'],
        items.map((i) => [i.teacher.employeeId, i.teacher.name, i.teacher.departments.join('; '), i.marked, i.present, i.late, i.halfDay, i.absent, i.onLeave, i.percent ?? '']));
    }
    res.json({ month: m.key, items });
  } catch (err) { next(err); }
}

async function mine(req, res, next) {
  try {
    const m = monthRange(req.query.month);
    const recs = await TeacherAttendance.find({ teacherId: req.user.sub, date: t({ $gte: m.from, $lte: m.to }) }).sort({ date: 1 }).lean();
    const c = emptyCounts();
    for (const r of recs) { c.marked += 1; c[KEY[r.status]] += 1; }
    res.json({ month: m.key, days: recs.map((r) => ({ date: isoDay(r.date), status: r.status, checkIn: r.checkIn, checkOut: r.checkOut, remarks: r.remarks })), summary: finish(c) });
  } catch (err) { next(err); }
}

module.exports = { register, saveRegister, monthlyReport, mine };
