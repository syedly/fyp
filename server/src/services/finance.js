/**
 * Fee rules shared by the Accounts office, the student portal and the payment webhook.
 * - Late fine: lateFinePerDay × whole days past the due date, capped at maxFine; frozen when paid or waived.
 * - Payable = amount − discount + fine; outstanding = payable − paid.
 * - Payments use an optimistic check on paidAmount so two payments at once cannot overpay a voucher.
 * - Installments (spec v2 Phase 12): payments cover installments in order. dueDate is always the due date of the
 *   first installment not yet covered, so overdue lists and fines work as before; when it moves on, the fine run up
 *   so far is kept in fineAccrued. Once the fee itself is covered no new fine runs.
 */
const crypto = require('crypto');
const FeeVoucher = require('../models/FeeVoucher');
const FeePayment = require('../models/FeePayment');

const DAY = 24 * 60 * 60 * 1000;

const code = (prefix) => `${prefix}-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
const newVoucherNo = () => code('FV');
const newReceiptNo = () => code('RC');

const netOf = (v) => Math.max(0, (v.amount || 0) - (v.discount || 0));

function fineOf(v, now = new Date()) {
  if (v.fineAmount != null) return v.fineAmount;
  if (v.fineWaived || v.status === 'Cancelled') return 0;
  const accrued = v.fineAccrued || 0;
  const daysLate = Math.floor((now - new Date(v.dueDate)) / DAY);
  // No fine keeps running once the fee itself is paid (only an earlier fine may be left).
  if (daysLate <= 0 || (v.paidAmount || 0) >= netOf(v)) return Math.min(v.maxFine || 0, accrued);
  return Math.min(v.maxFine || 0, accrued + daysLate * (v.lateFinePerDay || 0));
}

/** Adds whole months in UTC, keeping the day where the month has it (31 Jan + 1 month = 28/29 Feb). */
function addMonths(date, months) {
  const d = new Date(date);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

/** Splits a whole-rupee amount by a plan: equal parts (or its percents); the last installment takes the rounding. */
function splitAmount(net, plan) {
  const n = plan.installments;
  const parts = [];
  for (let i = 0; i < n - 1; i += 1) parts.push(plan.percents?.length === n ? Math.round((net * plan.percents[i]) / 100) : Math.floor(net / n));
  parts.push(net - parts.reduce((a, b) => a + b, 0));
  return parts;
}

function buildInstallments(net, plan, firstDue) {
  return splitAmount(net, plan).map((amount, i) => ({ no: i + 1, amount, dueDate: addMonths(firstDue, i * (plan.intervalMonths || 0)) }));
}

/** Each installment's paid / remaining / status for a voucher, payments covering them in order. */
function installmentState(o, now = new Date()) {
  if (!o.installments?.length) return null;
  let left = o.paidAmount || 0;
  return o.installments.map((it) => {
    const paid = Math.min(it.amount, Math.max(0, left));
    left -= paid;
    const remaining = it.amount - paid;
    const due = new Date(it.dueDate);
    let status = 'Upcoming';
    if (o.status === 'Cancelled') status = 'Cancelled';
    else if (remaining <= 0) status = 'Paid';
    else if (due < now) status = 'Overdue';
    else if (paid > 0) status = 'Partial';
    else if (due - now <= 31 * DAY) status = 'Due';
    return { no: it.no, amount: it.amount, dueDate: it.dueDate, paid, remaining, status };
  });
}

/** Due date of the first installment not yet covered by `paid` (the last one once all are covered). */
function currentDueDate(installments, paid) {
  let sum = 0;
  for (const it of installments) { sum += it.amount; if (paid < sum) return new Date(it.dueDate); }
  return new Date(installments[installments.length - 1].dueDate);
}

/**
 * After a discount change: the installment amounts must add up to the new net amount. The difference is taken
 * from (or added to) the last installments first, never below what is already paid towards them.
 */
function rebalanceInstallments(v) {
  if (!v.installments?.length) return;
  const items = v.installments.map((i) => ({ no: i.no, amount: i.amount, dueDate: i.dueDate }));
  let diff = netOf(v) - items.reduce((a, b) => a + b.amount, 0);
  if (diff > 0) items[items.length - 1].amount += diff;
  let covered = v.paidAmount || 0;
  const floors = items.map((i) => { const f = Math.min(i.amount, covered); covered -= f; return f; });
  for (let i = items.length - 1; i >= 0 && diff < 0; i -= 1) {
    const take = Math.min(items[i].amount - floors[i], -diff);
    items[i].amount -= take;
    diff += take;
  }
  v.installments = items;
  v.dueDate = currentDueDate(items, v.paidAmount || 0);
}

function voucherView(v, now = new Date()) {
  const o = v.toObject ? v.toObject() : { ...v };
  const fine = fineOf(o, now);
  const payable = Math.max(0, o.amount - (o.discount || 0) + fine);
  const outstanding = o.status === 'Cancelled' ? 0 : Math.max(0, payable - (o.paidAmount || 0));
  const overdue = ['Unpaid', 'Partial'].includes(o.status) && new Date(o.dueDate) < now && (o.paidAmount || 0) < netOf(o);
  const schedule = installmentState(o, now);
  const next = schedule?.find((i) => i.remaining > 0) || null;
  // With all installments paid only a fine may be left: that is due now.
  const nextInstallment = next ? { no: next.no, of: schedule.length, amount: next.remaining, dueDate: next.dueDate, status: next.status }
    : schedule && outstanding > 0 ? { no: null, of: schedule.length, amount: outstanding, dueDate: o.dueDate, status: 'Fine' } : null;
  return {
    ...o, fine, payable, outstanding, overdue, displayStatus: overdue ? 'Overdue' : o.status,
    ...(schedule ? { installments: schedule, nextInstallment } : {}),
  };
}

function httpError(status, message, code_) {
  const e = new Error(message);
  e.status = status;
  e.code = code_;
  return e;
}

/** Records a payment and updates the voucher. Returns { payment, voucher }. */
async function recordPayment(voucherId, { amount, method, reference = '', receivedBy = null, onlineSessionId }) {
  const v = await FeeVoucher.findById(voucherId);
  if (!v) throw httpError(404, 'Voucher not found');
  if (v.status === 'Cancelled') throw httpError(409, 'This voucher is cancelled', 'VOUCHER_CANCELLED');
  if (v.status === 'Paid') throw httpError(409, 'This voucher is already paid', 'ALREADY_PAID');
  const view = voucherView(v);
  if (amount > view.outstanding) throw httpError(400, `Amount is more than the outstanding Rs ${view.outstanding}`, 'VALIDATION_ERROR');

  const newPaid = v.paidAmount + amount;
  const full = newPaid >= view.payable;
  const set = { paidAmount: newPaid, status: full ? 'Paid' : 'Partial' };
  if (full) { set.paidAt = new Date(); set.fineAmount = view.fine; }
  else {
    // Keep the fine run up so far when the due date moves on or the fee itself is now covered.
    const nextDue = v.installments?.length ? currentDueDate(v.installments, newPaid) : v.dueDate;
    if (+nextDue !== +v.dueDate || newPaid >= netOf(v)) { set.fineAccrued = view.fine; set.dueDate = nextDue; }
  }
  // Optimistic: only if nobody paid in between.
  const updated = await FeeVoucher.findOneAndUpdate({ _id: v._id, paidAmount: v.paidAmount, status: v.status }, { $set: set }, { returnDocument: 'after' });
  if (!updated) throw httpError(409, 'The voucher changed while paying; reload and try again', 'CONFLICT');
  try {
    const payment = await FeePayment.create({
      receiptNo: newReceiptNo(), voucherId: v._id, studentId: v.studentId, amount, method, reference, receivedBy,
      ...(onlineSessionId ? { onlineSessionId } : {}),
    });
    return { payment, voucher: voucherView(updated) };
  } catch (err) {
    // Roll the voucher back if the payment row could not be written (e.g. a replayed online session).
    await FeeVoucher.updateOne({ _id: v._id }, { $set: { paidAmount: v.paidAmount, status: v.status, paidAt: v.paidAt || null, fineAmount: v.fineAmount ?? null, fineAccrued: v.fineAccrued || 0, dueDate: v.dueDate } });
    if (err.code === 11000) throw httpError(409, 'This payment was already recorded', 'DUPLICATE_PAYMENT');
    throw err;
  }
}

module.exports = {
  fineOf, voucherView, recordPayment, newVoucherNo, newReceiptNo, httpError, netOf, addMonths, splitAmount, buildInstallments, installmentState, currentDueDate, rebalanceInstallments,
};
