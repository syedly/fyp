/**
 * Finance (Accounts office) and student fee records.
 * Office: fee structures (finance.fees.*), vouchers (finance.vouchers.manage), payments (finance.payments.record),
 * summary / defaulters / CSV (finance.reports.view). Student: own vouchers, payments, PDF and online payment.
 */
const crypto = require('crypto');
const mongoose = require('mongoose');
const FeeStructure = require('../models/FeeStructure');
const FeeVoucher = require('../models/FeeVoucher');
const FeePayment = require('../models/FeePayment');
const DegreeProgram = require('../models/DegreeProgram');
const Semester = require('../models/Semester');
const CourseEnrollment = require('../models/CourseEnrollment');
const User = require('../models/User');
const FeeConcession = require('../models/FeeConcession');
const FeePlan = require('../models/FeePlan');
const { voucherView, recordPayment, newVoucherNo, httpError, rebalanceInstallments } = require('../services/finance');
const { applyConcessions, studentBlock, ensureDefaultPlans } = require('./feePlanController');
const { sendVoucherPdf } = require('../services/voucherPdf');
const { getSettings } = require('../services/settings');
const { getStripe, stripeConfigured, demoPaymentsEnabled } = require('../services/stripe');

const t = (v) => mongoose.trusted(v);
const DAY = 24 * 60 * 60 * 1000;
const fail = (res, status, error, code) => res.status(status).json({ error, ...(code ? { code } : {}) });
const sumItems = (items) => items.reduce((n, i) => n + Number(i.amount), 0);
const cleanItems = (items) => items.map((i) => ({ head: String(i.head).trim(), amount: Math.round(Number(i.amount)) }));
const escapeRegex = (s = '') => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* ───────── Fee structures ───────── */

async function listStructures(req, res, next) {
  try {
    const q = {};
    if (req.query.programId) q.programId = req.query.programId;
    if (req.query.status) q.status = req.query.status;
    const items = await FeeStructure.find(q).populate('programId', 'name code').populate('sessionId', 'name').sort({ programId: 1, semesterNumber: 1 }).lean();
    res.json({ items });
  } catch (err) { next(err); }
}

async function createStructure(req, res, next) {
  try {
    if (!(await DegreeProgram.exists({ _id: req.body.programId }))) return fail(res, 400, 'Program not found', 'VALIDATION_ERROR');
    const items = cleanItems(req.body.items);
    const item = await FeeStructure.create({
      title: req.body.title, programId: req.body.programId, semesterNumber: req.body.semesterNumber, sessionId: req.body.sessionId || null,
      items, total: sumItems(items), dueDays: req.body.dueDays ?? 14, lateFinePerDay: req.body.lateFinePerDay ?? 100, maxFine: req.body.maxFine ?? 3000,
      createdBy: req.user.sub,
    });
    res.status(201).json({ item: await FeeStructure.findById(item._id).populate('programId', 'name code').populate('sessionId', 'name').lean() });
  } catch (err) {
    if (err.code === 11000) return fail(res, 409, 'An active fee structure already exists for this program, semester and session', 'DUPLICATE');
    next(err);
  }
}

async function updateStructure(req, res, next) {
  try {
    const item = await FeeStructure.findById(req.params.id);
    if (!item) return fail(res, 404, 'Fee structure not found');
    for (const k of ['title', 'dueDays', 'lateFinePerDay', 'maxFine', 'status']) if (req.body[k] !== undefined) item[k] = req.body[k];
    if (req.body.items) { item.items = cleanItems(req.body.items); item.total = sumItems(item.items); }
    await item.save();
    res.json({ item: await FeeStructure.findById(item._id).populate('programId', 'name code').populate('sessionId', 'name').lean(), note: 'Vouchers already issued keep their amounts.' });
  } catch (err) {
    if (err.code === 11000) return fail(res, 409, 'An active fee structure already exists for this program, semester and session', 'DUPLICATE');
    next(err);
  }
}

/* ───────── Vouchers ───────── */

const VOUCHER_POPULATE = [
  { path: 'studentId', select: 'name email' },
  { path: 'programId', select: 'name code' },
  { path: 'semesterId', select: 'name' },
];

async function voucherFilter(query) {
  const q = {};
  for (const k of ['programId', 'semesterId', 'studentId', 'feeStructureId']) if (query[k]) q[k] = query[k];
  if (query.status === 'Overdue') {
    q.status = t({ $in: ['Unpaid', 'Partial'] });
    q.dueDate = t({ $lt: new Date() });
  } else if (query.status) q.status = query.status;
  if (query.search) {
    const r = new RegExp(escapeRegex(query.search), 'i');
    const users = await User.find({ role: 'Student', $or: t([{ name: r }, { email: r }]) }).select('_id').lean();
    q.$or = [{ voucherNo: r }, { studentId: t({ $in: users.map((u) => u._id) }) }];
  }
  return q;
}

async function listVouchers(req, res, next) {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Number(req.query.limit) || 25);
    const q = await voucherFilter(req.query);
    const [items, total] = await Promise.all([
      FeeVoucher.find(q).populate(VOUCHER_POPULATE).sort({ issueDate: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      FeeVoucher.countDocuments(q),
    ]);
    res.json({ items: items.map((v) => voucherView(v)), total, page, pages: Math.max(1, Math.ceil(total / limit)) });
  } catch (err) { next(err); }
}

/** Students of a program in a semester: those with an active enrollment record for that program and semester. */
async function programStudents(programId, semesterId) {
  const ids = await CourseEnrollment.distinct('studentId', { programId, semesterId, status: t({ $in: ['Enrolled', 'Completed'] }) });
  return User.find({ _id: t({ $in: ids }), role: 'Student', status: 'Active' }).select('_id').lean();
}

async function generateVouchers(req, res, next) {
  try {
    const fs = await FeeStructure.findById(req.body.feeStructureId).lean();
    if (!fs || fs.status !== 'Active') return fail(res, 400, 'Fee structure not found or archived', 'VALIDATION_ERROR');
    const semester = await Semester.findById(req.body.semesterId).lean();
    if (!semester) return fail(res, 400, 'Semester not found', 'VALIDATION_ERROR');
    let students;
    if (req.body.studentIds?.length) {
      students = await User.find({ _id: t({ $in: req.body.studentIds }), role: 'Student' }).select('_id').lean();
      if (students.length !== new Set(req.body.studentIds.map(String)).size) return fail(res, 400, 'Some students were not found', 'VALIDATION_ERROR');
    } else {
      students = await programStudents(fs.programId, semester._id);
    }
    const dueDate = req.body.dueDate ? new Date(req.body.dueDate) : new Date(Date.now() + fs.dueDays * DAY);
    let created = 0;
    let skipped = 0;
    let withConcession = 0;
    // Scholarships / concessions of these students, applied as each voucher is issued (spec v2 Phase 12).
    const concessions = await FeeConcession.find({ studentId: t({ $in: students.map((s) => s._id) }), status: 'Active' }).lean();
    for (const st of students) {
      try {
        const doc = await FeeVoucher.create({
          voucherNo: newVoucherNo(), studentId: st._id, feeStructureId: fs._id, programId: fs.programId, semesterId: semester._id,
          title: `${fs.title} — ${semester.name}`, items: fs.items, amount: fs.total, lateFinePerDay: fs.lateFinePerDay, maxFine: fs.maxFine,
          dueDate, issuedBy: req.user.sub,
        });
        created += 1;
        const own = concessions.filter((c) => String(c.studentId) === String(st._id));
        if (own.length && await applyConcessions(doc, own)) withConcession += 1;
      } catch (err) {
        if (err.code === 11000) { skipped += 1; continue; }
        throw err;
      }
    }
    res.status(201).json({ created, skipped, students: students.length, dueDate, withConcession });
  } catch (err) { next(err); }
}

// One-off voucher (e.g. re-admission, library fine, transcript fee).
async function createVoucher(req, res, next) {
  try {
    const st = await User.findOne({ _id: req.body.studentId, role: 'Student' }).select('_id').lean();
    if (!st) return fail(res, 400, 'Student not found', 'VALIDATION_ERROR');
    const items = cleanItems(req.body.items);
    const v = await FeeVoucher.create({
      voucherNo: newVoucherNo(), studentId: st._id, semesterId: req.body.semesterId || null, programId: req.body.programId || null,
      title: req.body.title, items, amount: sumItems(items), dueDate: new Date(req.body.dueDate),
      lateFinePerDay: req.body.lateFinePerDay || 0, maxFine: req.body.maxFine || 0, remarks: req.body.remarks || '', issuedBy: req.user.sub,
    });
    res.status(201).json({ item: voucherView(await FeeVoucher.findById(v._id).populate(VOUCHER_POPULATE).lean()) });
  } catch (err) { next(err); }
}

async function getVoucher(req, res, next) {
  try {
    const v = await FeeVoucher.findById(req.params.id).populate(VOUCHER_POPULATE).lean();
    if (!v) return fail(res, 404, 'Voucher not found');
    const payments = await FeePayment.find({ voucherId: v._id }).populate('receivedBy', 'name').sort({ paidAt: 1 }).lean();
    res.json({ item: voucherView(v), payments });
  } catch (err) { next(err); }
}

// Discount, due date, fine waiver, remarks, or cancel (only without payments).
async function updateVoucher(req, res, next) {
  try {
    const v = await FeeVoucher.findById(req.params.id);
    if (!v) return fail(res, 404, 'Voucher not found');
    if (v.status === 'Cancelled') return fail(res, 409, 'This voucher is cancelled', 'VOUCHER_CANCELLED');
    if (req.body.status === 'Cancelled') {
      if (v.paidAmount > 0) return fail(res, 409, 'A voucher with payments cannot be cancelled', 'HAS_PAYMENTS');
      v.status = 'Cancelled';
    }
    if (v.status === 'Paid' && (req.body.discount !== undefined || req.body.waiveFine !== undefined)) {
      return fail(res, 409, 'This voucher is already paid', 'ALREADY_PAID');
    }
    if (req.body.dueDate !== undefined && v.installments?.length) {
      return fail(res, 400, 'This voucher is paid in installments: change its plan (or first due date) instead', 'PLAN_DUE_DATES');
    }
    if (req.body.discount !== undefined) {
      if (req.body.discount > v.amount) return fail(res, 400, 'Discount cannot exceed the voucher amount', 'VALIDATION_ERROR');
      if (v.amount - req.body.discount < v.paidAmount) return fail(res, 400, `The student has already paid ${v.paidAmount}; the discount can be at most ${v.amount - v.paidAmount}`, 'VALIDATION_ERROR');
      v.discount = req.body.discount;
      rebalanceInstallments(v);
    }
    if (req.body.dueDate !== undefined) v.dueDate = new Date(req.body.dueDate);
    if (req.body.waiveFine === true) { v.fineWaived = true; v.fineAmount = 0; }
    if (req.body.remarks !== undefined) v.remarks = req.body.remarks;
    // A discount can settle a partly paid voucher.
    const view = voucherView(v);
    if (v.status === 'Partial' && view.outstanding === 0) { v.status = 'Paid'; v.paidAt = new Date(); v.fineAmount = view.fine; }
    await v.save();
    res.json({ item: voucherView(await FeeVoucher.findById(v._id).populate(VOUCHER_POPULATE).lean()) });
  } catch (err) { next(err); }
}

async function addPayment(req, res, next) {
  try {
    const out = await recordPayment(req.params.id, { amount: Math.round(req.body.amount), method: req.body.method, reference: req.body.reference || '', receivedBy: req.user.sub });
    res.status(201).json(out);
  } catch (err) { next(err); }
}

/* ───────── Reports ───────── */

async function summary(req, res, next) {
  try {
    const q = {};
    if (req.query.semesterId) q.semesterId = req.query.semesterId;
    if (req.query.programId) q.programId = req.query.programId;
    q.status = t({ $ne: 'Cancelled' });
    const vouchers = (await FeeVoucher.find(q).populate('programId', 'name code').lean()).map((v) => voucherView(v));
    const byProgram = {};
    for (const v of vouchers) {
      const k = v.programId?.code || 'Other';
      byProgram[k] ||= { program: v.programId?.name || 'Other / one-off', billed: 0, collected: 0, outstanding: 0, vouchers: 0, overdue: 0 };
      const p = byProgram[k];
      p.billed += v.payable; p.collected += v.paidAmount; p.outstanding += v.outstanding; p.vouchers += 1; if (v.overdue) p.overdue += 1;
    }
    const total = (k) => vouchers.reduce((n, v) => n + (v[k] || 0), 0);
    const since = new Date(Date.now() - 30 * DAY);
    const recent = await FeePayment.aggregate([{ $match: { paidAt: { $gte: since } } }, { $group: { _id: '$method', amount: { $sum: '$amount' }, n: { $sum: 1 } } }]);
    res.json({
      totals: {
        billed: total('payable'), collected: total('paidAmount'), outstanding: total('outstanding'), vouchers: vouchers.length,
        paid: vouchers.filter((v) => v.status === 'Paid').length, overdue: vouchers.filter((v) => v.overdue).length,
        collectionRate: total('payable') ? Math.round((total('paidAmount') / total('payable')) * 1000) / 10 : null,
      },
      byProgram: Object.values(byProgram),
      last30Days: recent.map((r) => ({ method: r._id, amount: r.amount, payments: r.n })),
    });
  } catch (err) { next(err); }
}

async function defaulters(req, res, next) {
  try {
    const vouchers = (await FeeVoucher.find({ status: t({ $in: ['Unpaid', 'Partial'] }), dueDate: t({ $lt: new Date() }) }).populate(VOUCHER_POPULATE).lean()).map((v) => voucherView(v));
    const byStudent = {};
    for (const v of vouchers) {
      const k = String(v.studentId?._id);
      byStudent[k] ||= { student: v.studentId, program: v.programId?.name || '', vouchers: 0, outstanding: 0, oldestDue: v.dueDate };
      byStudent[k].vouchers += 1; byStudent[k].outstanding += v.outstanding;
      if (new Date(v.dueDate) < new Date(byStudent[k].oldestDue)) byStudent[k].oldestDue = v.dueDate;
    }
    res.json({ items: Object.values(byStudent).sort((a, b) => b.outstanding - a.outstanding) });
  } catch (err) { next(err); }
}

const csvCell = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

async function exportVouchers(req, res, next) {
  try {
    const q = await voucherFilter(req.query);
    const items = (await FeeVoucher.find(q).populate(VOUCHER_POPULATE).sort({ issueDate: -1 }).limit(10000).lean()).map((v) => voucherView(v));
    const rows = [['Voucher', 'Student', 'Email', 'Program', 'Semester', 'Title', 'Amount', 'Discount', 'Fine', 'Payable', 'Paid', 'Outstanding', 'Due date', 'Status']];
    for (const v of items) {
      rows.push([v.voucherNo, v.studentId?.name, v.studentId?.email, v.programId?.code, v.semesterId?.name, v.title, v.amount, v.discount, v.fine, v.payable, v.paidAmount, v.outstanding, new Date(v.dueDate).toISOString().slice(0, 10), v.displayStatus]);
    }
    if (req.query.format === 'xlsx') {
      return require('../services/xlsx').sendXlsx(res, { filename: 'fee-vouchers.xlsx', title: 'Fee vouchers', columns: rows[0], rows: rows.slice(1), sheet: 'Fee vouchers' });
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="fee-vouchers.csv"');
    res.send(`﻿${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}`);
  } catch (err) { next(err); }
}

// Office view of one student's fee record.
async function studentRecord(req, res, next) {
  try {
    const st = await User.findOne({ _id: req.params.studentId, role: 'Student' }).select('name email').lean();
    if (!st) return fail(res, 404, 'Student not found');
    res.json(await feeRecordOf(st));
  } catch (err) { next(err); }
}

async function feeRecordOf(student) {
  await ensureDefaultPlans();
  const [vouchers, payments, concessions, plansOpen] = await Promise.all([
    FeeVoucher.find({ studentId: student._id }).populate(VOUCHER_POPULATE).sort({ issueDate: -1 }).lean(),
    FeePayment.find({ studentId: student._id }).populate('voucherId', 'voucherNo title').sort({ paidAt: -1 }).lean(),
    FeeConcession.find({ studentId: student._id }).populate('semesterId', 'name').sort({ createdAt: -1 }).lean(),
    FeePlan.countDocuments({ active: true, installments: t({ $gt: 1 }) }),
  ]);
  const views = vouchers.map((v) => ({ ...voucherView(v), canChoosePlan: plansOpen > 0 && !studentBlock(v) }));
  const live = views.filter((v) => v.status !== 'Cancelled');
  // The next amount the student has to pay, across all vouchers.
  const upcoming = live.filter((v) => v.outstanding > 0)
    .map((v) => ({ voucherId: v._id, voucherNo: v.voucherNo, title: v.title, amount: v.nextInstallment ? v.nextInstallment.amount : v.outstanding, dueDate: v.dueDate, installment: v.nextInstallment, overdue: v.overdue }))
    .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
  return {
    student,
    vouchers: views,
    upcoming,
    concessions: concessions.map((c) => ({ _id: c._id, kind: c.kind, title: c.title, percent: c.percent, amount: c.amount, semester: c.semesterId?.name || null, status: c.status, createdAt: c.createdAt })),
    payments: payments.map((p) => ({ _id: p._id, receiptNo: p.receiptNo, amount: p.amount, method: p.method, reference: p.reference, paidAt: p.paidAt, voucherNo: p.voucherId?.voucherNo, voucherTitle: p.voucherId?.title })),
    totals: {
      billed: live.reduce((n, v) => n + v.payable, 0),
      paid: live.reduce((n, v) => n + v.paidAmount, 0),
      outstanding: live.reduce((n, v) => n + v.outstanding, 0),
      overdue: live.filter((v) => v.overdue).length,
    },
    onlinePayments: stripeConfigured() ? 'stripe' : demoPaymentsEnabled() ? 'demo' : 'off',
  };
}

/* ───────── Student ───────── */

async function myFees(req, res, next) {
  try {
    const st = await User.findById(req.user.sub).select('name email').lean();
    res.json(await feeRecordOf(st));
  } catch (err) { next(err); }
}

async function voucherPdfFor(res, v) {
  const [settings, student, program, semester] = await Promise.all([
    getSettings(), User.findById(v.studentId).select('name email').lean(),
    v.programId ? DegreeProgram.findById(v.programId).select('name').lean() : null,
    v.semesterId ? Semester.findById(v.semesterId).select('name').lean() : null,
  ]);
  sendVoucherPdf(res, { voucher: voucherView(v), student, university: { name: settings.universityName }, program: program?.name, semester: semester?.name });
}

async function myVoucherPdf(req, res, next) {
  try {
    const v = await FeeVoucher.findOne({ _id: req.params.id, studentId: req.user.sub }).lean();
    if (!v) return fail(res, 404, 'Voucher not found');
    await voucherPdfFor(res, v);
  } catch (err) { next(err); }
}

async function officeVoucherPdf(req, res, next) {
  try {
    const v = await FeeVoucher.findById(req.params.id).lean();
    if (!v) return fail(res, 404, 'Voucher not found');
    await voucherPdfFor(res, v);
  } catch (err) { next(err); }
}

/**
 * Student pays the outstanding amount online. Demo mode (no Stripe, not production): recorded at once as an
 * "Online (demo)" payment. With Stripe: a Checkout session; the webhook records the payment (handleFeeCheckout).
 */
async function payOnline(req, res, next) {
  try {
    const v = await FeeVoucher.findOne({ _id: req.params.id, studentId: req.user.sub });
    if (!v) return fail(res, 404, 'Voucher not found');
    const view = voucherView(v);
    if (view.outstanding <= 0 || v.status === 'Cancelled') return fail(res, 409, 'Nothing to pay on this voucher', 'ALREADY_PAID');
    // scope "installment": only the next installment (on a plan); otherwise everything outstanding.
    const amount = req.body?.scope === 'installment' && view.nextInstallment ? Math.min(view.outstanding, view.nextInstallment.amount) : view.outstanding;
    if (demoPaymentsEnabled()) {
      const sessionId = `demo_fee_${crypto.randomBytes(12).toString('hex')}`;
      const out = await recordPayment(v._id, { amount, method: 'Online', reference: view.nextInstallment?.no && amount < view.outstanding ? `Demo online payment · installment ${view.nextInstallment.no}` : 'Demo online payment', onlineSessionId: sessionId });
      return res.status(201).json({ ...out, demo: true });
    }
    if (!stripeConfigured()) return fail(res, 503, 'Online payments are not set up on this server.', 'PAYMENTS_NOT_CONFIGURED');
    const session = await getStripe().checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      line_items: [{ price_data: { currency: 'pkr', product_data: { name: `${v.title} (${v.voucherNo})` }, unit_amount: amount * 100 }, quantity: 1 }],
      success_url: `${process.env.CLIENT_URL}/student/fees?paid=${v.voucherNo}`,
      cancel_url: `${process.env.CLIENT_URL}/student/fees`,
      metadata: { feeVoucherId: String(v._id), studentId: String(v.studentId), amount: String(amount) },
    });
    res.json({ checkoutUrl: session.url });
  } catch (err) { next(err); }
}

/** Called by the Stripe webhook for fee checkouts. Idempotent through FeePayment.onlineSessionId. */
async function handleFeeCheckout(session) {
  const amount = Math.round(Number(session.amount_total || 0) / 100) || Number(session.metadata?.amount);
  try {
    await recordPayment(session.metadata.feeVoucherId, { amount, method: 'Online', reference: `Stripe ${session.payment_intent || session.id}`, onlineSessionId: session.id });
  } catch (err) {
    if (['DUPLICATE_PAYMENT', 'ALREADY_PAID'].includes(err.code)) return;
    throw err;
  }
}

module.exports = {
  listStructures, createStructure, updateStructure, listVouchers, generateVouchers, createVoucher, getVoucher, updateVoucher, addPayment,
  summary, defaulters, exportVouchers, studentRecord, myFees, myVoucherPdf, officeVoucherPdf, payOnline, handleFeeCheckout, httpError, feeRecordOf,
};
