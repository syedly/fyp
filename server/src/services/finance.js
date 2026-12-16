/**
 * Fee rules shared by the Accounts office, the student portal and the payment webhook.
 * - Late fine: lateFinePerDay × whole days past the due date, capped at maxFine; frozen when paid or waived.
 * - Payable = amount − discount + fine; outstanding = payable − paid.
 * - Payments use an optimistic check on paidAmount so two payments at once cannot overpay a voucher.
 */
const crypto = require('crypto');
const FeeVoucher = require('../models/FeeVoucher');
const FeePayment = require('../models/FeePayment');

const DAY = 24 * 60 * 60 * 1000;

const code = (prefix) => `${prefix}-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
const newVoucherNo = () => code('FV');
const newReceiptNo = () => code('RC');

function fineOf(v, now = new Date()) {
  if (v.fineAmount != null) return v.fineAmount;
  if (v.fineWaived || v.status === 'Cancelled') return 0;
  const daysLate = Math.floor((now - new Date(v.dueDate)) / DAY);
  if (daysLate <= 0) return 0;
  return Math.min(v.maxFine || 0, daysLate * (v.lateFinePerDay || 0));
}

function voucherView(v, now = new Date()) {
  const o = v.toObject ? v.toObject() : { ...v };
  const fine = fineOf(o, now);
  const payable = Math.max(0, o.amount - (o.discount || 0) + fine);
  const outstanding = o.status === 'Cancelled' ? 0 : Math.max(0, payable - (o.paidAmount || 0));
  const overdue = ['Unpaid', 'Partial'].includes(o.status) && new Date(o.dueDate) < now;
  return { ...o, fine, payable, outstanding, overdue, displayStatus: overdue ? 'Overdue' : o.status };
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
    await FeeVoucher.updateOne({ _id: v._id }, { $set: { paidAmount: v.paidAmount, status: v.status, paidAt: v.paidAt || null, fineAmount: v.fineAmount ?? null } });
    if (err.code === 11000) throw httpError(409, 'This payment was already recorded', 'DUPLICATE_PAYMENT');
    throw err;
  }
}

module.exports = { fineOf, voucherView, recordPayment, newVoucherNo, newReceiptNo, httpError };
