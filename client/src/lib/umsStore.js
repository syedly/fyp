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
export const admission = (id) => apiJSON(`/admissions/${encodeURIComponent(id)}`);
export const createAdmission = (b) => apiJSON('/admissions', json('POST', b));
export const updateAdmission = (id, b) => apiJSON(`/admissions/${id}`, json('PATCH', b));
export const pendingAdmissions = () => apiJSON('/admissions/pending');
export const admissionSections = (id) => apiJSON(`/admissions/${id}/sections`);
export const emailApplicant = (id, b) => apiJSON(`/admissions/${id}/email`, json('POST', b));
export const approveAdmission = (id, b) => apiJSON(`/admissions/${id}/approve`, json('POST', b));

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

export const ADMISSION_STATUS_STYLE = { Submitted: 'bg-sky-100 text-sky-800', UnderReview: 'bg-amber-100 text-amber-800', Accepted: 'bg-teal-100 text-teal-800', Approved: 'bg-emerald-100 text-emerald-800', Rejected: 'bg-red-100 text-red-800' };
export const ADMISSION_LABEL = { Submitted: 'New', UnderReview: 'Under review', Accepted: 'Approved · visit due', Approved: 'Admitted', Rejected: 'Rejected' };
export const ADMISSION_DOCUMENTS = ['CNIC or B-Form', 'Matric result', 'Intermediate result', 'Photo', 'Domicile'];
export const spaced = (s) => String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2');
export const day = (d) => (d ? new Date(d).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—');
export const rs = (n) => `Rs ${Number(n || 0).toLocaleString('en-PK')}`;
