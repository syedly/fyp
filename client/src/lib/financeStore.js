// Finance module API (server: /api/finance).
import { apiJSON, apiDownload } from './api';

const qs = (p = {}) => {
  const e = Object.entries(p).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return e.length ? `?${new URLSearchParams(e).toString()}` : '';
};
const json = (method, body) => ({ method, body: JSON.stringify(body) });

export const listStructures = (p) => apiJSON(`/finance/structures${qs(p)}`);
export const createStructure = (b) => apiJSON('/finance/structures', json('POST', b));
export const updateStructure = (id, b) => apiJSON(`/finance/structures/${id}`, json('PATCH', b));
export const listVouchers = (p) => apiJSON(`/finance/vouchers${qs(p)}`);
export const exportVouchers = (p, type = 'csv') => apiDownload(`/finance/vouchers/export${qs({ ...p, format: type === 'xlsx' ? 'xlsx' : undefined })}`, `fee-vouchers.${type}`);
export const generateVouchers = (b) => apiJSON('/finance/vouchers/generate', json('POST', b));
export const createVoucher = (b) => apiJSON('/finance/vouchers', json('POST', b));
export const getVoucher = (id) => apiJSON(`/finance/vouchers/${id}`);
export const updateVoucher = (id, b) => apiJSON(`/finance/vouchers/${id}`, json('PATCH', b));
export const voucherPdf = (id, no) => apiDownload(`/finance/vouchers/${id}/pdf`, `voucher-${no}.pdf`);
export const addPayment = (id, b) => apiJSON(`/finance/vouchers/${id}/payments`, json('POST', b));
export const financeSummary = (p) => apiJSON(`/finance/summary${qs(p)}`);
export const defaulters = () => apiJSON('/finance/defaulters');
export const studentFeeRecord = (id) => apiJSON(`/finance/students/${id}`);

export const myFees = () => apiJSON('/finance/my');
export const myVoucherPdf = (id, no) => apiDownload(`/finance/my/vouchers/${id}/pdf`, `voucher-${no}.pdf`);
export const payOnline = (id, scope = 'all') => apiJSON(`/finance/my/vouchers/${id}/pay`, json('POST', { scope }));
export const myPlanOptions = (id) => apiJSON(`/finance/my/vouchers/${id}/plans`);
export const chooseMyPlan = (id, planId) => apiJSON(`/finance/my/vouchers/${id}/plan`, json('POST', { planId }));

// Installment plans, scholarships / concessions, reminders (spec v2 Phase 12)
export const listPlans = () => apiJSON('/finance/plans');
export const createPlan = (b) => apiJSON('/finance/plans', json('POST', b));
export const updatePlan = (id, b) => apiJSON(`/finance/plans/${id}`, json('PATCH', b));
export const setVoucherPlan = (id, planId, firstDueDate) => apiJSON(`/finance/vouchers/${id}/plan`, json('PUT', { planId, ...(firstDueDate ? { firstDueDate } : {}) }));
export const listConcessions = (p) => apiJSON(`/finance/concessions${qs(p)}`);
export const createConcession = (b) => apiJSON('/finance/concessions', json('POST', b));
export const updateConcession = (id, b) => apiJSON(`/finance/concessions/${id}`, json('PATCH', b));
export const sendReminders = (days) => apiJSON('/finance/reminders', json('POST', { days }));

export const INSTALLMENT_STYLE = {
  Paid: 'bg-emerald-100 text-emerald-800',
  Partial: 'bg-sky-100 text-sky-800',
  Due: 'bg-amber-100 text-amber-800',
  Upcoming: 'bg-gray-100 text-gray-700',
  Overdue: 'bg-red-100 text-red-700',
  Cancelled: 'bg-gray-100 text-gray-400',
};
export const planText = (p) => (p.installments === 1 ? 'One payment' : `${p.installments} installments, ${p.intervalMonths} month${p.intervalMonths === 1 ? '' : 's'} apart${p.percents?.length ? ` (${p.percents.join(' / ')} %)` : ''}`);

export const rs = (n) => `Rs ${Number(n || 0).toLocaleString('en-PK')}`;
export const STATUS_STYLE = {
  Paid: 'bg-emerald-100 text-emerald-800',
  Partial: 'bg-sky-100 text-sky-800',
  Unpaid: 'bg-gray-100 text-gray-700',
  Overdue: 'bg-red-100 text-red-700',
  Cancelled: 'bg-gray-100 text-gray-400 line-through',
};
