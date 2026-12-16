/**
 * Staff and teacher attendance (spec v2 Phase 10), kept by the HR office. Mounted under /api/hr.
 * - hr.attendance.view / hr.attendance.manage: the daily register of every active employee (category "Teaching"
 *   = teacher attendance) and the monthly report; manage = mark Present / Absent / Late / Half Day.
 * - "On Leave" comes from approved staff leave and is locked; only a Super Admin may change it (with remarks).
 * - Employees with a linked staff record see their own month.
 * Percent = (Present + Late + ½ Half Day) / (days marked − days on leave).
 */
const mongoose = require('mongoose');
const StaffMember = require('../models/StaffMember');
const StaffLeave = require('../models/StaffLeave');
const StaffAttendance = require('../models/StaffAttendance');
const { isSuperAdmin } = require('../constants/permissions');
const { dayDate, isoDay, todayUTC, DAY_MS } = require('../services/timetable');
const { sendCsv } = require('../services/csv');

const t = mongoose.trusted;
const fail = (res, status, error, code, extra = {}) => res.status(status).json({ error, ...(code ? { code } : {}), ...extra });
const MAX_DAYS = 180;

function monthRange(m) {
  const key = /^\d{4}-\d{2}$/.test(m || '') ? m : isoDay(todayUTC()).slice(0, 7);
  const from = dayDate(`${key}-01`);
  return { key, from, to: new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 0)) };
}

/** Approved leave of these staff overlapping [from, to]; (staffId, date) -> leave. */
async function leavesBetween(staffIds, from, to) {
  const rows = await StaffLeave.find({ staffId: t({ $in: staffIds }), status: 'Approved', from: t({ $lt: new Date(to.getTime() + DAY_MS) }), to: t({ $gte: from }) }).select('staffId type from to reason').lean();
  return (staffId, date) => {
    const k = isoDay(date);
    return rows.find((l) => String(l.staffId) === String(staffId) && isoDay(l.from) <= k && k <= isoDay(l.to)) || null;
  };
}

const emptyCounts = () => ({ marked: 0, present: 0, late: 0, halfDay: 0, absent: 0, onLeave: 0 });
const KEY = { Present: 'present', Late: 'late', 'Half Day': 'halfDay', Absent: 'absent', 'On Leave': 'onLeave' };
function finish(c) {
  const den = c.marked - c.onLeave;
  return { ...c, percent: den > 0 ? Math.round(((c.present + c.late + c.halfDay / 2) / den) * 1000) / 10 : null };
}

/* ───────── Daily register ───────── */

async function register(req, res, next) {
  try {
    const date = req.query.date ? dayDate(req.query.date) : todayUTC();
    if (!date) return fail(res, 400, 'date: must be a date', 'VALIDATION_ERROR');
    const filter = { status: t({ $in: ['Active', 'On Leave'] }) };
    if (req.query.category) filter.category = req.query.category;
    if (req.query.departmentId) filter.departmentId = req.query.departmentId;
    const staff = await StaffMember.find(filter).select('staffId name designation category departmentId office userId').populate('departmentId', 'name').sort({ name: 1 }).lean();
    const ids = staff.map((s) => s._id);
    const [records, leaveOn] = await Promise.all([
      StaffAttendance.find({ staffId: t({ $in: ids }), date }).populate('markedBy', 'name').lean(),
      leavesBetween(ids, date, date),
    ]);
    const recOf = new Map(records.map((r) => [String(r.staffId), r]));
    const rows = staff.map((s) => {
      const r = recOf.get(String(s._id));
      const leave = leaveOn(s._id, date);
      const base = { staff: s, checkIn: r?.checkIn || '', checkOut: r?.checkOut || '', remarks: r?.remarks || '', markedBy: r?.markedBy?.name || '', leave: leave ? { type: leave.type, reason: leave.reason, from: isoDay(leave.from), to: isoDay(leave.to) } : null };
      if (r?.source === 'override') return { ...base, status: r.status, locked: 'override' };
      if (leave) return { ...base, status: 'On Leave', locked: 'leave' };
      return { ...base, status: r && r.status !== 'On Leave' ? r.status : null, locked: null };
    });
    const counts = rows.reduce((m, r) => (r.status ? { ...m, [r.status]: (m[r.status] || 0) + 1 } : m), {});
    res.json({ date: isoDay(date), rows, counts, canOverride: isSuperAdmin(req.authUser), future: date > todayUTC() });
  } catch (err) { next(err); }
}

async function saveRegister(req, res, next) {
  try {
    const me = req.authUser;
    const date = dayDate(req.body.date);
    if (!date) return fail(res, 400, 'date: must be a date', 'VALIDATION_ERROR');
    if (date > todayUTC()) return fail(res, 409, 'Attendance can be marked on the day or afterwards', 'TOO_EARLY');
    const records = req.body.records || [];
    const ids = records.map((r) => String(r.staffId));
    if (new Set(ids).size !== ids.length) return fail(res, 400, 'An employee appears twice', 'DUPLICATE_STAFF');
    const staff = await StaffMember.find({ _id: t({ $in: ids }) }).select('_id status').lean();
    if (staff.length !== ids.length) return fail(res, 400, 'Unknown staff record', 'NOT_FOUND');
    const existing = new Map((await StaffAttendance.find({ staffId: t({ $in: ids }), date }).lean()).map((r) => [String(r.staffId), r]));
    const leaveOn = await leavesBetween(ids, date, date);
    const sup = isSuperAdmin(me);
    const ops = [];
    for (const r of records) {
      const prev = existing.get(String(r.staffId));
      const leave = leaveOn(r.staffId, date);
      const lockedStatus = prev?.source === 'override' ? prev.status : leave ? 'On Leave' : null;
      let source = 'hr';
      if (lockedStatus && r.status !== lockedStatus) {
        if (!sup) return fail(res, 400, 'This employee is on approved leave (or a Super Admin set this day); only a Super Admin can change it', 'LEAVE_LOCKED', { staffId: r.staffId });
        if (!String(r.remarks || '').trim()) return fail(res, 400, 'remarks: give a reason for overriding', 'REASON_REQUIRED', { staffId: r.staffId });
        source = 'override';
      } else if (lockedStatus) {
        source = prev?.source === 'override' ? 'override' : 'leave';
      } else if (r.status === 'On Leave') {
        if (!sup) return fail(res, 400, '"On Leave" comes from an approved leave request', 'LEAVE_LOCKED', { staffId: r.staffId });
        source = 'override';
      }
      ops.push({
        updateOne: {
          filter: { staffId: r.staffId, date },
          update: { $set: { status: r.status, checkIn: r.checkIn || '', checkOut: r.checkOut || '', remarks: r.remarks || '', source, leaveId: leave?._id || null, markedBy: me._id } },
          upsert: true,
        },
      });
    }
    if (ops.length) await StaffAttendance.bulkWrite(ops);
    res.json({ ok: true, saved: ops.length });
  } catch (err) { next(err); }
}

/* ───────── Reports ───────── */

async function monthlyReport(req, res, next) {
  try {
    const m = monthRange(req.query.month);
    const filter = {};
    if (req.query.category) filter.category = req.query.category;
    if (req.query.departmentId) filter.departmentId = req.query.departmentId;
    const staff = await StaffMember.find(filter).select('staffId name designation category status departmentId').populate('departmentId', 'name').sort({ name: 1 }).lean();
    const recs = await StaffAttendance.find({ staffId: t({ $in: staff.map((s) => s._id) }), date: t({ $gte: m.from, $lte: m.to }) }).select('staffId status').lean();
    const per = new Map();
    for (const r of recs) {
      const k = String(r.staffId);
      if (!per.has(k)) per.set(k, emptyCounts());
      const c = per.get(k);
      c.marked += 1;
      c[KEY[r.status]] += 1;
    }
    const items = staff.filter((s) => per.has(String(s._id)) || ['Active', 'On Leave'].includes(s.status))
      .map((s) => ({ staff: s, ...finish(per.get(String(s._id)) || emptyCounts()) }));
    if (['csv', 'xlsx'].includes(req.query.format)) {
      return sendCsv(res, `staff-attendance-${m.key}.csv`, ['Staff ID', 'Name', 'Designation', 'Category', 'Department', 'Days marked', 'Present', 'Late', 'Half day', 'Absent', 'On leave', 'Attendance %'],
        items.map((i) => [i.staff.staffId, i.staff.name, i.staff.designation, i.staff.category, i.staff.departmentId?.name || '', i.marked, i.present, i.late, i.halfDay, i.absent, i.onLeave, i.percent ?? '']));
    }
    res.json({ month: m.key, items });
  } catch (err) { next(err); }
}

async function myAttendance(req, res, next) {
  try {
    const staff = await StaffMember.findOne({ userId: req.user.sub }).select('_id name staffId').lean();
    if (!staff) return res.json({ staff: null, month: monthRange(req.query.month).key, days: [], summary: finish(emptyCounts()) });
    const m = monthRange(req.query.month);
    const recs = await StaffAttendance.find({ staffId: staff._id, date: t({ $gte: m.from, $lte: m.to }) }).sort({ date: 1 }).lean();
    const c = emptyCounts();
    for (const r of recs) { c.marked += 1; c[KEY[r.status]] += 1; }
    res.json({ staff, month: m.key, days: recs.map((r) => ({ date: isoDay(r.date), status: r.status, checkIn: r.checkIn, checkOut: r.checkOut, remarks: r.remarks })), summary: finish(c) });
  } catch (err) { next(err); }
}

/** After a staff leave is approved: "On Leave" on every day of it except Sundays (Super Admin overrides are kept). */
async function applyStaffLeave(leave, userId) {
  const from = dayDate(leave.from);
  let to = dayDate(leave.to);
  if (to - from > MAX_DAYS * DAY_MS) to = new Date(from.getTime() + MAX_DAYS * DAY_MS);
  const ops = [];
  for (let d = from; d <= to; d = new Date(d.getTime() + DAY_MS)) {
    if (d.getUTCDay() === 0) continue;
    ops.push({
      updateOne: {
        filter: { staffId: leave.staffId, date: d, source: t({ $ne: 'override' }) },
        update: { $set: { status: 'On Leave', source: 'leave', leaveId: leave._id, remarks: `${leave.type} leave`, markedBy: userId } },
        upsert: true,
      },
    });
  }
  if (!ops.length) return 0;
  try {
    await StaffAttendance.bulkWrite(ops, { ordered: false });
  } catch (err) {
    // An override row makes its upsert collide on the unique index: that day keeps the override.
    if (err.code !== 11000 && !(err.writeErrors || []).every((e) => e.code === 11000)) throw err;
  }
  return ops.length;
}

module.exports = { register, saveRegister, monthlyReport, myAttendance, applyStaffLeave };
