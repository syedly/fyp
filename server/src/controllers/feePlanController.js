/**
 * Installment plans, scholarships / concessions and fee reminders (spec v2 Phase 12).
 * Office: plans and concessions (finance.fees.* / finance.vouchers.manage), setting a voucher's plan, reminders.
 * Student: the plans open for one of their vouchers, choosing one (own vouchers only).
 */
const mongoose = require('mongoose');
const FeePlan = require('../models/FeePlan');
const FeeConcession = require('../models/FeeConcession');
const FeeVoucher = require('../models/FeeVoucher');
const Semester = require('../models/Semester');
const User = require('../models/User');
const { voucherView, buildInstallments, netOf, rebalanceInstallments } = require('../services/finance');
const { notify, officeStaff } = require('../services/notify');

const t = (v) => mongoose.trusted(v);
const DAY = 24 * 60 * 60 * 1000;
const fail = (res, status, error, code) => res.status(status).json({ error, ...(code ? { code } : {}) });
const dateText = (d) => new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
const rs = (n) => `Rs ${Number(n || 0).toLocaleString('en-PK')}`;

const DEFAULT_PLANS = [
  { name: 'Full payment', description: 'Pay the whole semester fee by the due date.', installments: 1, intervalMonths: 0, order: 1 },
  { name: 'Two installments (half each)', description: 'Half by the due date, the other half two months later.', installments: 2, intervalMonths: 2, order: 2 },
  { name: 'Four monthly installments', description: 'A quarter by the due date, then one quarter every month.', installments: 4, intervalMonths: 1, order: 3 },
];

/** The university's starting plans, created the first time plans are looked at (Accounts can edit or switch them off). */
async function ensureDefaultPlans() {
  if (await FeePlan.estimatedDocumentCount()) return;
  try { await FeePlan.insertMany(DEFAULT_PLANS, { ordered: false }); } catch (err) { if (err.code !== 11000) throw err; }
}

function checkPercents(body, installments) {
  if (!body.percents?.length) return '';
  if (body.percents.length !== installments) return `percents: give one share per installment (${installments})`;
  const sum = body.percents.reduce((a, b) => a + Number(b), 0);
  if (Math.abs(sum - 100) > 0.001) return `percents: the shares add up to ${sum}, not 100`;
  return '';
}

/* ───────── Plans (office) ───────── */

async function listPlans(req, res, next) {
  try {
    await ensureDefaultPlans();
    const items = await FeePlan.find().sort({ order: 1, installments: 1 }).lean();
    const used = await FeeVoucher.aggregate([{ $match: { 'plan.planId': { $ne: null } } }, { $group: { _id: '$plan.planId', n: { $sum: 1 } } }]);
    const usedBy = Object.fromEntries(used.map((u) => [String(u._id), u.n]));
    res.json({ items: items.map((p) => ({ ...p, vouchers: usedBy[String(p._id)] || 0 })) });
  } catch (err) { next(err); }
}

async function createPlan(req, res, next) {
  try {
    const installments = req.body.installments;
    const bad = checkPercents(req.body, installments);
    if (bad) return fail(res, 400, bad, 'VALIDATION_ERROR');
    const item = await FeePlan.create({
      name: req.body.name, description: req.body.description || '', installments, intervalMonths: installments === 1 ? 0 : (req.body.intervalMonths ?? 1),
      percents: req.body.percents?.length ? req.body.percents : undefined, minAmount: req.body.minAmount || 0, active: req.body.active !== false,
      order: req.body.order ?? 10, createdBy: req.user.sub,
    });
    res.status(201).json({ item });
  } catch (err) {
    if (err.code === 11000) return fail(res, 409, 'A plan with this name already exists', 'DUPLICATE');
    next(err);
  }
}

async function updatePlan(req, res, next) {
  try {
    const item = await FeePlan.findById(req.params.id);
    if (!item) return fail(res, 404, 'Plan not found');
    for (const k of ['name', 'description', 'installments', 'intervalMonths', 'minAmount', 'active', 'order']) if (req.body[k] !== undefined) item[k] = req.body[k];
    if (req.body.percents !== undefined) item.percents = req.body.percents?.length ? req.body.percents : undefined;
    if (item.installments === 1) item.intervalMonths = 0;
    const bad = checkPercents({ percents: item.percents }, item.installments);
    if (bad) return fail(res, 400, bad, 'VALIDATION_ERROR');
    await item.save();
    res.json({ item, note: 'Vouchers already on this plan keep their schedule.' });
  } catch (err) {
    if (err.code === 11000) return fail(res, 409, 'A plan with this name already exists', 'DUPLICATE');
    next(err);
  }
}

/* ───────── Choosing a plan ───────── */

/** Why a student may not (yet) choose a plan for this voucher, or '' if they may. */
function studentBlock(v, now = new Date()) {
  if (!v.feeStructureId) return 'Installments are only offered on semester fee vouchers.';
  if (v.status === 'Cancelled') return 'This voucher is cancelled.';
  if (v.plan?.planId) return `You chose "${v.plan.name}" for this voucher. Ask the Accounts office to change it.`;
  if (v.paidAmount > 0 || v.status !== 'Unpaid') return 'A payment has already been made on this voucher. Ask the Accounts office to change how you pay.';
  if (new Date(v.dueDate) < now) return 'The due date has passed. Ask the Accounts office to set a plan.';
  return '';
}

function optionsFor(v, plans) {
  const net = netOf(v);
  return plans.map((p) => {
    const open = p.active && net >= (p.minAmount || 0);
    return {
      planId: p._id, name: p.name, description: p.description, installments: p.installments, intervalMonths: p.intervalMonths,
      available: open, reason: !p.active ? 'Not offered at the moment' : open ? '' : `Only for fees of ${rs(p.minAmount)} or more`,
      schedule: open ? buildInstallments(net, p, v.dueDate) : [],
    };
  });
}

/** Student: the plans for one of their vouchers, with the schedule each would give. */
async function myPlanOptions(req, res, next) {
  try {
    const v = await FeeVoucher.findOne({ _id: req.params.id, studentId: req.user.sub }).lean();
    if (!v) return fail(res, 404, 'Voucher not found');
    await ensureDefaultPlans();
    const plans = await FeePlan.find({ active: true }).sort({ order: 1, installments: 1 }).lean();
    const block = studentBlock(v);
    res.json({ voucher: voucherView(v), canChoose: !block, reason: block, options: block ? [] : optionsFor(v, plans) });
  } catch (err) { next(err); }
}

async function applyPlan(v, plan, by, byOffice) {
  v.installments = buildInstallments(netOf(v), plan, v.installments?.length ? v.installments[0].dueDate : v.dueDate);
  v.dueDate = v.installments[0].dueDate;
  v.plan = { planId: plan._id, name: plan.name, chosenAt: new Date(), chosenBy: by, byOffice };
  await v.save();
  return voucherView(v);
}

async function chooseMyPlan(req, res, next) {
  try {
    const v = await FeeVoucher.findOne({ _id: req.params.id, studentId: req.user.sub });
    if (!v) return fail(res, 404, 'Voucher not found');
    const block = studentBlock(v);
    if (block) return fail(res, 409, block, 'PLAN_LOCKED');
    const plan = await FeePlan.findById(req.body.planId).lean();
    if (!plan || !plan.active) return fail(res, 400, 'This plan is not offered', 'VALIDATION_ERROR');
    if (netOf(v) < (plan.minAmount || 0)) return fail(res, 400, `This plan is only for fees of ${rs(plan.minAmount)} or more`, 'VALIDATION_ERROR');
    // One conditional update, so two requests at once cannot both choose.
    const installments = buildInstallments(netOf(v), plan, v.dueDate);
    const fresh = await FeeVoucher.findOneAndUpdate(
      { _id: v._id, plan: null, paidAmount: 0, status: 'Unpaid' },
      { $set: { installments, dueDate: installments[0].dueDate, remindedAt: null, plan: { planId: plan._id, name: plan.name, chosenAt: new Date(), chosenBy: req.user.sub, byOffice: false } } },
      { returnDocument: 'after' },
    ).lean();
    if (!fresh) return fail(res, 409, 'A plan was already chosen for this voucher', 'PLAN_LOCKED');
    const item = voucherView(fresh);
    const me = await User.findById(req.user.sub).select('name').lean();
    notify(req.app.get('io'), await officeStaff('Accounts', null), {
      type: 'fee', title: 'Installment plan chosen', body: `${me?.name}: ${plan.name} for ${v.voucherNo} (${rs(netOf(v))})`, link: '/admin/finance',
    });
    res.json({ item });
  } catch (err) { next(err); }
}

/** Office: set or change a voucher's plan (any due date), or remove it. Only while nothing is paid. */
async function setVoucherPlan(req, res, next) {
  try {
    const v = await FeeVoucher.findById(req.params.id);
    if (!v) return fail(res, 404, 'Voucher not found');
    if (v.status === 'Cancelled' || v.status === 'Paid') return fail(res, 409, `This voucher is ${v.status.toLowerCase()}`, 'VOUCHER_CLOSED');
    if (v.paidAmount > 0) return fail(res, 409, 'The plan cannot change after a payment; adjust the voucher instead', 'HAS_PAYMENTS');
    if (req.body.planId === null) {
      if (v.installments?.length) v.dueDate = v.installments[0].dueDate;
      v.plan = null; v.installments = undefined; v.fineAccrued = 0;
      await v.save();
      return res.json({ item: voucherView(v) });
    }
    const plan = await FeePlan.findById(req.body.planId).lean();
    if (!plan) return fail(res, 400, 'Plan not found', 'VALIDATION_ERROR');
    if (req.body.firstDueDate) { v.installments = undefined; v.dueDate = new Date(req.body.firstDueDate); }
    const item = await applyPlan(v, plan, req.user.sub, true);
    notify(req.app.get('io'), [v.studentId], {
      type: 'fee', title: 'Fee installment plan set', body: `${plan.name} for ${v.voucherNo}. First installment ${rs(item.installments[0].amount)} due ${dateText(item.installments[0].dueDate)}.`, link: '/student/fees',
    });
    res.json({ item });
  } catch (err) { next(err); }
}

/* ───────── Scholarships and concessions ───────── */

const discountOf = (c, amount) => Math.min(amount, Math.round(c.percent ? (amount * c.percent) / 100 : c.amount || 0));

/**
 * Puts a student's active concessions on a semester fee voucher (not one-off vouchers). The office's own
 * discount on top of earlier concessions is kept. Returns true when the voucher changed.
 */
async function applyConcessions(v, list = null) {
  if (!v.feeStructureId || !['Unpaid', 'Partial'].includes(v.status)) return false;
  const all = list || await FeeConcession.find({ studentId: v.studentId, status: 'Active' }).lean();
  const mine = all.filter((c) => !c.semesterId || String(c.semesterId) === String(v.semesterId));
  const before = (v.concessions || []).reduce((n, c) => n + c.amount, 0);
  const manual = Math.max(0, (v.discount || 0) - before);
  let room = v.amount - manual;
  const rows = mine.map((c) => {
    const amount = Math.min(room, discountOf(c, v.amount));
    room -= amount;
    return { concessionId: c._id, kind: c.kind, title: c.title, amount };
  }).filter((c) => c.amount > 0);
  const after = rows.reduce((n, c) => n + c.amount, 0);
  const discount = manual + after;
  if (discount === v.discount && rows.length === (v.concessions || []).length) return false;
  if (v.amount - discount < (v.paidAmount || 0)) return false; // would leave the student overpaid: the office decides
  v.concessions = rows.length ? rows : undefined;
  v.discount = discount;
  rebalanceInstallments(v);
  if (v.status === 'Partial' && voucherView(v).outstanding === 0) { v.status = 'Paid'; v.paidAt = new Date(); v.fineAmount = voucherView(v).fine; }
  await v.save();
  return true;
}

async function listConcessions(req, res, next) {
  try {
    const q = {};
    if (req.query.studentId) q.studentId = req.query.studentId;
    if (req.query.status) q.status = req.query.status;
    const items = await FeeConcession.find(q).populate('studentId', 'name email registrationNo').populate('semesterId', 'name')
      .populate('createdBy', 'name').sort({ createdAt: -1 }).limit(500).lean();
    res.json({ items });
  } catch (err) { next(err); }
}

async function createConcession(req, res, next) {
  try {
    const st = await User.findOne({ _id: req.body.studentId, role: 'Student' }).select('_id name').lean();
    if (!st) return fail(res, 400, 'Student not found', 'VALIDATION_ERROR');
    if (!req.body.percent && !req.body.amount) return fail(res, 400, 'Give a percentage or an amount', 'VALIDATION_ERROR');
    if (req.body.percent && req.body.amount) return fail(res, 400, 'Give a percentage or an amount, not both', 'VALIDATION_ERROR');
    if (req.body.semesterId && !(await Semester.exists({ _id: req.body.semesterId }))) return fail(res, 400, 'Semester not found', 'VALIDATION_ERROR');
    const item = await FeeConcession.create({
      studentId: st._id, kind: req.body.kind, title: req.body.title, percent: req.body.percent || 0, amount: Math.round(req.body.amount || 0),
      semesterId: req.body.semesterId || null, remarks: req.body.remarks || '', createdBy: req.user.sub,
    });
    // Apply to the student's open semester fee vouchers straight away.
    const open = await FeeVoucher.find({ studentId: st._id, feeStructureId: t({ $ne: null }), status: t({ $in: ['Unpaid', 'Partial'] }) });
    const list = await FeeConcession.find({ studentId: st._id, status: 'Active' }).lean();
    let applied = 0;
    for (const v of open) if (await applyConcessions(v, list)) applied += 1;
    notify(req.app.get('io'), [st._id], {
      type: 'fee', title: `${item.kind} granted`, body: `${item.title}: ${item.percent ? `${item.percent}% of the semester fee` : rs(item.amount)}${applied ? ` — applied to ${applied} open voucher(s)` : ''}.`, link: '/student/fees',
    });
    res.status(201).json({ item, appliedTo: applied });
  } catch (err) { next(err); }
}

async function updateConcession(req, res, next) {
  try {
    const item = await FeeConcession.findById(req.params.id);
    if (!item) return fail(res, 404, 'Not found');
    if (req.body.remarks !== undefined) item.remarks = req.body.remarks;
    if (req.body.status === 'Revoked' && item.status !== 'Revoked') { item.status = 'Revoked'; item.revokedBy = req.user.sub; item.revokedAt = new Date(); }
    await item.save();
    res.json({ item, note: 'Vouchers already issued keep their discount; edit a voucher to change it.' });
  } catch (err) { next(err); }
}

/* ───────── Reminders ───────── */

/**
 * Notifies students whose current installment / voucher is due within `days` days or overdue. A voucher is
 * reminded at most once every 3 days, so the daily job and the office button never spam.
 */
async function sendReminders(io, { days = 3, now = new Date() } = {}) {
  const vouchers = await FeeVoucher.find({
    status: t({ $in: ['Unpaid', 'Partial'] }), dueDate: t({ $lte: new Date(now.getTime() + days * DAY) }),
    $or: [{ remindedAt: null }, { remindedAt: t({ $lt: new Date(now.getTime() - 3 * DAY) }) }],
  }).limit(5000);
  let sent = 0;
  for (const v of vouchers) {
    const view = voucherView(v, now);
    if (view.outstanding <= 0) continue;
    const amount = view.nextInstallment ? view.nextInstallment.amount : view.outstanding;
    const what = view.nextInstallment?.no ? `Installment ${view.nextInstallment.no} of ${view.nextInstallment.of} (${rs(amount)})` : `${rs(amount)}`;
    const late = view.overdue;
    await notify(io, [v.studentId], {
      type: 'fee', title: late ? 'Fee overdue' : 'Fee due soon',
      body: `${v.title} (${v.voucherNo}): ${what} ${late ? `was due on ${dateText(v.dueDate)}. A late fine applies until it is paid` : `is due on ${dateText(v.dueDate)}`}.`, link: '/student/fees',
    });
    await FeeVoucher.updateOne({ _id: v._id }, { $set: { remindedAt: now } });
    sent += 1;
  }
  return sent;
}

async function remindNow(req, res, next) {
  try {
    const sent = await sendReminders(req.app.get('io'), { days: req.body.days ?? 3 });
    res.json({ sent });
  } catch (err) { next(err); }
}

let timer = null;
/** Daily fee reminders (first run a minute after start). Not started in tests that set FEE_REMINDERS=off. */
function startFeeReminders(io) {
  if (timer || process.env.FEE_REMINDERS === 'off') return;
  const run = () => sendReminders(io).catch((err) => console.error('fee reminders failed:', err.message));
  setTimeout(run, 60 * 1000).unref();
  timer = setInterval(run, DAY);
  timer.unref();
}

module.exports = {
  listPlans, createPlan, updatePlan, myPlanOptions, chooseMyPlan, setVoucherPlan, listConcessions, createConcession, updateConcession,
  remindNow, sendReminders, startFeeReminders, applyConcessions, ensureDefaultPlans, studentBlock,
};
