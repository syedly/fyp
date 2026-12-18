/** API helpers for UMS Phase 6: admission, library, HR, IT support, settings, reports. */
import { apiJSON, apiDownload } from './api';

const json = (method, body) => ({ method, body: JSON.stringify(body ?? {}) });
const qs = (p = {}) => {
  const e = Object.entries(p).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return e.length ? `?${new URLSearchParams(e).toString()}` : '';
};

// Admission
export const admissionPublic = () => apiJSON('/admissions/public');
export const applyAdmission = (b) => apiJSON('/admissions/public/apply', json('POST', b));
// The online form verifies the applicant's email with a 6-digit code before they can apply.
export const sendAdmissionCode = (email) => apiJSON('/admissions/public/email-code', json('POST', { email }));
export const verifyAdmissionCode = (email, code) => apiJSON('/admissions/public/email-code/verify', json('POST', { email, code }));
export const admissions = (p) => apiJSON(`/admissions${qs(p)}`);
export const exportAdmissions = (p, type = 'csv') => apiDownload(`/admissions/export${qs({ ...p, format: type === 'xlsx' ? 'xlsx' : undefined })}`, `admissions.${type}`);
export const createAdmission = (b) => apiJSON('/admissions', json('POST', b));
export const updateAdmission = (id, b) => apiJSON(`/admissions/${id}`, json('PATCH', b));
export const admissionSections = (id) => apiJSON(`/admissions/${id}/sections`);
export const approveAdmission = (id, b) => apiJSON(`/admissions/${id}/approve`, json('POST', b));

// Library
export const books = (p) => apiJSON(`/library/books${qs(p)}`);
export const createBook = (b) => apiJSON('/library/books', json('POST', b));
export const updateBook = (id, b) => apiJSON(`/library/books/${id}`, json('PATCH', b));
export const deleteBook = (id) => apiJSON(`/library/books/${id}`, { method: 'DELETE' });
export const librarySummary = () => apiJSON('/library/summary');
export const libraryMembers = (q) => apiJSON(`/library/members${qs({ q })}`);
export const loans = (p) => apiJSON(`/library/issues${qs(p)}`);
export const exportLoans = (p, type = 'csv') => apiDownload(`/library/issues/export${qs({ ...p, format: type === 'xlsx' ? 'xlsx' : undefined })}`, `library-loans.${type}`);
export const issueBook = (b) => apiJSON('/library/issues', json('POST', b));
export const returnBook = (id) => apiJSON(`/library/issues/${id}/return`, { method: 'POST' });
export const settleFine = (id, action) => apiJSON(`/library/issues/${id}/fine`, json('POST', { action }));
export const myLoans = () => apiJSON('/library/my');

// HR
export const hrDepartments = () => apiJSON('/hr/departments');
export const staff = (p) => apiJSON(`/hr/staff${qs(p)}`);
export const exportStaff = (type = 'csv') => apiDownload(`/hr/staff/export${type === 'xlsx' ? '?format=xlsx' : ''}`, `staff.${type}`);
export const createStaff = (b) => apiJSON('/hr/staff', json('POST', b));
export const updateStaff = (id, b) => apiJSON(`/hr/staff/${id}`, json('PATCH', b));
export const staffLeaves = (p) => apiJSON(`/hr/leaves${qs(p)}`);
export const fileStaffLeave = (b) => apiJSON('/hr/leaves', json('POST', b));
export const decideStaffLeave = (id, b) => apiJSON(`/hr/leaves/${id}`, json('PATCH', b));
export const myHr = () => apiJSON('/hr/me');
export const applyMyLeave = (b) => apiJSON('/hr/me/leaves', json('POST', b));

// IT support
export const TICKET_CATEGORIES = ['Account & login', 'Network & Wi-Fi', 'LMS / Feham', 'Email', 'Hardware', 'Software', 'Other'];
export const createTicket = (b) => apiJSON('/it/tickets', json('POST', b));
export const myTickets = () => apiJSON('/it/tickets/mine');
export const tickets = (p) => apiJSON(`/it/tickets${qs(p)}`);
export const ticket = (id) => apiJSON(`/it/tickets/${id}`);
export const commentTicket = (id, b) => apiJSON(`/it/tickets/${id}/comments`, json('POST', b));
export const updateTicket = (id, b) => apiJSON(`/it/tickets/${id}`, json('PATCH', b));

// Settings
export const settings = () => apiJSON('/settings');
export const publicSettings = () => apiJSON('/settings/public');
export const saveSettings = (b) => apiJSON('/settings', json('PATCH', b));

// Reports
export const reportFilters = () => apiJSON('/reports/filters');
export const report = (kind, p) => apiJSON(`/reports/${kind}${qs(p)}`);
export const downloadReport = (kind, format, p) => apiDownload(`/reports/${kind}${qs({ ...p, format })}`, `${kind}-report.${format}`);
export const studentReport = (id) => apiJSON(`/reports/students/${id}`);
export const attendanceShortage = (p) => apiJSON(`/academic/reports/attendance-shortage${qs(p)}`);

export const TICKET_STATUS_STYLE = { Open: 'bg-sky-100 text-sky-800', InProgress: 'bg-amber-100 text-amber-800', Resolved: 'bg-emerald-100 text-emerald-800', Closed: 'bg-gray-100 text-gray-600' };
export const ADMISSION_STATUS_STYLE = { Submitted: 'bg-sky-100 text-sky-800', UnderReview: 'bg-amber-100 text-amber-800', Approved: 'bg-emerald-100 text-emerald-800', Rejected: 'bg-red-100 text-red-800' };
export const LEAVE_STATUS_STYLE = { Pending: 'bg-amber-100 text-amber-800', Approved: 'bg-emerald-100 text-emerald-800', Rejected: 'bg-red-100 text-red-800' };
export const spaced = (s) => String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2');
export const day = (d) => (d ? new Date(d).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—');
export const rs = (n) => `Rs ${Number(n || 0).toLocaleString('en-PK')}`;
