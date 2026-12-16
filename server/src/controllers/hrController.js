/**
 * HR: staff records (teaching and non-teaching) and staff leave.
 * hr.staff.view / hr.staff.manage for records; hr.leave.review to file and decide leave.
 * An employee whose record is linked to their account (same email) sees it and applies for leave themselves.
 * Annual leave can't exceed the yearly allowance (approved annual days in the calendar year).
 */
const mongoose = require('mongoose');
const StaffMember = require('../models/StaffMember');
const StaffLeave = require('../models/StaffLeave');
const User = require('../models/User');
const Department = require('../models/Department');
const { nextSimpleId } = require('../services/idGen');
const { notify } = require('../services/notify');
const { sendCsv } = require('../services/csv');
const { applyStaffLeave } = require('./staffAttendanceController');

const t = mongoose.trusted;
const DAY = 24 * 60 * 60 * 1000;
const fail = (res, status, error, code) => res.status(status).json(code ? { error, code } : { error });
const FIELDS = ['name', 'email', 'phone', 'cnic', 'designation', 'category', 'departmentId', 'office', 'employmentType', 'joiningDate', 'basicPay', 'annualLeaveDays', 'status', 'notes'];
const pick = (b) => Object.fromEntries(FIELDS.filter((k) => b[k] !== undefined).map((k) => [k, b[k] === '' && ['departmentId', 'joiningDate', 'basicPay'].includes(k) ? null : b[k]]));
const leaveDays = (from, to) => Math.floor((new Date(to).setHours(0, 0, 0, 0) - new Date(from).setHours(0, 0, 0, 0)) / DAY) + 1;

async function linkUser(doc) {
  if (!doc.email) { doc.userId = null; return; }
  const u = await User.findOne({ email: doc.email.toLowerCase(), role: t({ $in: ['Teacher', 'Admin'] }) }).select('_id').lean();
  doc.userId = u?._id || null;
}

async function annualUsed(staffId, year, exceptId) {
  const start = new Date(year, 0, 1);
  const end = new Date(year + 1, 0, 1);
  const rows = await StaffLeave.find({ staffId, type: 'Annual', status: 'Approved', from: t({ $gte: start, $lt: end }), ...(exceptId ? { _id: t({ $ne: exceptId }) } : {}) }).select('days').lean();
  return rows.reduce((n, r) => n + r.days, 0);
}

/* ───────── Staff ───────── */

async function listStaff(req, res, next) {
  try {
    const filter = {};
    for (const f of ['category', 'status', 'departmentId']) if (req.query[f]) filter[f] = req.query[f];
    if (req.query.q) {
      const r = new RegExp(String(req.query.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 60), 'i');
      filter.$or = [{ name: t({ $regex: r }) }, { email: t({ $regex: r }) }, { staffId: t({ $regex: r }) }, { designation: t({ $regex: r }) }];
    }
    const [items, byCategory, byStatus] = await Promise.all([
      StaffMember.find(filter).populate('departmentId', 'name code').sort({ name: 1 }).limit(1000).lean(),
      StaffMember.aggregate([{ $group: { _id: '$category', n: { $sum: 1 } } }]),
      StaffMember.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    ]);
    res.json({ items, byCategory: Object.fromEntries(byCategory.map((x) => [x._id, x.n])), byStatus: Object.fromEntries(byStatus.map((x) => [x._id, x.n])) });
  } catch (err) { next(err); }
}

async function exportStaff(req, res, next) {
  try {
    const items = await StaffMember.find({}).populate('departmentId', 'name').sort({ name: 1 }).lean();
    sendCsv(res, 'staff.csv', ['Staff ID', 'Name', 'Email', 'Phone', 'Designation', 'Category', 'Department', 'Office', 'Employment', 'Joined', 'Status'],
      items.map((s) => [s.staffId, s.name, s.email, s.phone, s.designation, s.category, s.departmentId?.name, s.office, s.employmentType, s.joiningDate?.toISOString().slice(0, 10), s.status]));
  } catch (err) { next(err); }
}

async function createStaff(req, res, next) {
  try {
    const doc = { ...pick(req.body), staffId: await nextSimpleId(StaffMember, 'staffId', 'STF') };
    await linkUser(doc);
    const item = await StaffMember.create(doc);
    res.status(201).json({ item });
  } catch (err) {
    if (err.code === 11000) return fail(res, 409, 'Please try again (staff number clash)', 'DUPLICATE');
    next(err);
  }
}

async function updateStaff(req, res, next) {
  try {
    const item = await StaffMember.findById(req.params.id);
    if (!item) return fail(res, 404, 'Staff record not found');
    Object.assign(item, pick(req.body));
    if (req.body.email !== undefined) await linkUser(item);
    await item.save();
    res.json({ item });
  } catch (err) { next(err); }
}

/* ───────── Leave ───────── */

async function listLeaves(req, res, next) {
  try {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.staffId) filter.staffId = req.query.staffId;
    const items = await StaffLeave.find(filter).populate('staffId', 'name staffId designation').populate('decidedBy', 'name').sort({ createdAt: -1 }).limit(500).lean();
    res.json({ items });
  } catch (err) { next(err); }
}

async function fileLeave(staff, body, userId) {
  if (new Date(body.to) < new Date(body.from)) return { error: 'The leave ends before it starts', status: 400, code: 'VALIDATION_ERROR' };
  const days = leaveDays(body.from, body.to);
  if (days > 180) return { error: 'A leave request can be at most 180 days', status: 400, code: 'VALIDATION_ERROR' };
  const item = await StaffLeave.create({ staffId: staff._id, type: body.type, from: body.from, to: body.to, days, reason: body.reason, filedBy: userId });
  return { item };
}

async function createLeave(req, res, next) {
  try {
    const staff = await StaffMember.findById(req.body.staffId);
    if (!staff) return fail(res, 404, 'Staff record not found');
    const r = await fileLeave(staff, req.body, req.user.sub);
    if (r.error) return fail(res, r.status, r.error, r.code);
    res.status(201).json({ item: r.item });
  } catch (err) { next(err); }
}

async function decideLeave(req, res, next) {
  try {
    const leave = await StaffLeave.findById(req.params.id);
    if (!leave) return fail(res, 404, 'Leave request not found');
    if (leave.status !== 'Pending') return fail(res, 409, `This request is already ${leave.status.toLowerCase()}`, 'LEAVE_CLOSED');
    const { status, remarks = '' } = req.body;
    if (status === 'Rejected' && !remarks.trim()) return fail(res, 400, 'remarks: give a reason for the rejection', 'VALIDATION_ERROR');
    const staff = await StaffMember.findById(leave.staffId).lean();
    if (status === 'Approved' && leave.type === 'Annual') {
      const used = await annualUsed(leave.staffId, new Date(leave.from).getFullYear(), leave._id);
      if (used + leave.days > (staff?.annualLeaveDays ?? 20)) return fail(res, 409, `Only ${(staff?.annualLeaveDays ?? 20) - used} annual leave day(s) left this year`, 'LEAVE_BALANCE');
    }
    Object.assign(leave, { status, remarks, decidedBy: req.user.sub, decidedAt: new Date() });
    await leave.save();
    if (status === 'Approved') await applyStaffLeave(leave, req.user.sub);
    if (staff?.userId) notify(req.app.get('io'), [staff.userId], { type: 'hr', title: `Your ${leave.type.toLowerCase()} leave was ${status.toLowerCase()}`, body: remarks, link: '/hr/me' });
    res.json({ item: leave });
  } catch (err) { next(err); }
}

/* ───────── Self service (teachers and staff with a linked record) ───────── */

async function myRecord(req, res, next) {
  try {
    const staff = await StaffMember.findOne({ userId: req.user.sub }).populate('departmentId', 'name').lean();
    if (!staff) return res.json({ staff: null, leaves: [] });
    const [leaves, used] = await Promise.all([StaffLeave.find({ staffId: staff._id }).sort({ createdAt: -1 }).lean(), annualUsed(staff._id, new Date().getFullYear())]);
    const { basicPay, cnic, notes, ...visible } = staff;
    res.json({ staff: visible, leaves, annualLeft: Math.max(0, (staff.annualLeaveDays ?? 20) - used) });
  } catch (err) { next(err); }
}

async function applyMyLeave(req, res, next) {
  try {
    const staff = await StaffMember.findOne({ userId: req.user.sub });
    if (!staff) return fail(res, 404, 'HR has no staff record linked to your account', 'NO_STAFF_RECORD');
    const r = await fileLeave(staff, req.body, req.user.sub);
    if (r.error) return fail(res, r.status, r.error, r.code);
    const hr = await User.find({ role: 'Admin', status: 'Active', $or: [{ adminType: 'SuperAdmin' }, { subAdminOffice: 'HR' }] }).select('_id').lean();
    notify(req.app.get('io'), hr.map((h) => h._id), { type: 'hr', title: `Leave request from ${staff.name}`, body: `${r.item.type}, ${r.item.days} day(s)`, link: '/admin/hr?tab=leave' });
    res.status(201).json({ item: r.item });
  } catch (err) { next(err); }
}

/** Department names for the staff form. */
async function departments(req, res, next) {
  try { res.json({ items: await Department.find({}).select('name code').sort({ name: 1 }).lean() }); } catch (err) { next(err); }
}

module.exports = { departments, listStaff, exportStaff, createStaff, updateStaff, listLeaves, createLeave, decideLeave, myRecord, applyMyLeave };
