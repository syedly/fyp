import { useCallback, useRef } from 'react';
import { apiJSON, apiDownload } from './api';

/**
 * Wraps a loader so only the latest call's result is applied: when filters change quickly, an older request that
 * finishes last must not overwrite newer data. Usage: const latest = useLatest(); latest(promise).then(...).
 */
export function useLatest() {
  const seq = useRef(0);
  return useCallback((promise) => {
    const n = ++seq.current;
    return promise.then((v) => (n === seq.current ? v : new Promise(() => {})), (e) => (n === seq.current ? Promise.reject(e) : new Promise(() => {})));
  }, []);
}

/** Official class attendance, Approved Leave and staff attendance (spec v2 Phase 10). */
function qs(params = {}) {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') sp.set(k, v); });
  const s = sp.toString();
  return s ? `?${s}` : '';
}
const send = (method, body) => ({ method, body: JSON.stringify(body || {}) });

export const STUDENT_STATUSES = ['Present', 'Late', 'Absent'];
export const STATUS_STYLE = {
  Present: 'att-present', Late: 'att-late', Absent: 'att-absent', 'Approved Leave': 'att-leave',
  'Half Day': 'att-late', 'On Leave': 'att-leave',
};
export const STAFF_STATUSES = ['Present', 'Late', 'Half Day', 'Absent'];
export const LEAVE_TYPES = ['Sick', 'Family', 'Marriage ceremony', 'Bereavement', 'Emergency', 'Personal', 'Other'];

// Teacher
export const myClasses = (date) => apiJSON(`/class-attendance/classes${qs({ date })}`);
export const sheet = (offeringId, date) => apiJSON(`/class-attendance/sheet${qs({ offeringId, date })}`);
export const saveSheet = (b) => apiJSON('/class-attendance/sheet', send('PUT', b));
export const offeringSummary = (id) => apiJSON(`/class-attendance/offerings/${id}/summary`);
export const offeringCsv = (id, type = 'csv') => apiDownload(`/class-attendance/offerings/${id}/summary?format=${type === 'xlsx' ? 'xlsx' : 'csv'}`, `attendance.${type}`);

// Super Admin
export const override = (b) => apiJSON('/class-attendance/override', send('PATCH', b));

// Student
export const myAttendance = (semesterId) => apiJSON(`/class-attendance/my${qs({ semesterId })}`);

// Office
export const reportOptions = () => apiJSON('/class-attendance/report/options');
export const report = (p) => apiJSON(`/class-attendance/report${qs(p)}`);
export const reportCsv = (p, type = 'csv') => apiDownload(`/class-attendance/report${qs({ ...p, format: type === 'xlsx' ? 'xlsx' : 'csv' })}`, `attendance-${p.view || 'report'}.${type}`);

// HR
export const staffRegister = (p) => apiJSON(`/hr/attendance${qs(p)}`);
export const saveStaffRegister = (b) => apiJSON('/hr/attendance', send('PUT', b));
export const staffReport = (p) => apiJSON(`/hr/attendance/report${qs(p)}`);
export const staffReportCsv = (p, type = 'csv') => apiDownload(`/hr/attendance/report${qs({ ...p, format: type === 'xlsx' ? 'xlsx' : 'csv' })}`, `staff-attendance-${p.month || ''}.${type}`);
export const myStaffAttendance = (month) => apiJSON(`/hr/me/attendance${qs({ month })}`);

export const pct = (v) => (v === null || v === undefined ? '—' : `${v}%`);
export const thisMonth = () => new Date().toISOString().slice(0, 7);
export const policyText = (p) => (p ? `Below ${p.threshold}% is short. Late counts as ${p.lateWeight}% of a class; approved leave is ${p.leave === 'Excused' ? 'left out of the total' : p.leave === 'Present' ? 'counted as attended' : 'counted as absent'}.` : '');
