/** Student records and class reports (spec v2 Phase 14). The server checks every permission and ownership. */
import { apiDownload, apiJSON } from './api';

const qs = (p = {}) => {
  const e = Object.entries(p).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return e.length ? `?${new URLSearchParams(e).toString()}` : '';
};
const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const TYPE_LABEL = {
  Admitted: 'Admitted', Enrolled: 'Enrolled in a course', Promoted: 'Promoted', SemesterChanged: 'Semester changed', SectionChanged: 'Section changed',
  ProgramChanged: 'Program changed', StatusChanged: 'Standing changed', Graduated: 'Graduated',
};
export const TYPE_STYLE = {
  Admitted: 'bg-sky-100 text-sky-800', Enrolled: 'bg-gray-100 text-gray-700', Promoted: 'bg-emerald-100 text-emerald-800', SemesterChanged: 'bg-amber-100 text-amber-800',
  SectionChanged: 'bg-amber-100 text-amber-800', ProgramChanged: 'bg-amber-100 text-amber-800', StatusChanged: 'bg-red-100 text-red-700', Graduated: 'bg-violet-100 text-violet-800',
};

// Student
export const myRecord = () => apiJSON('/records/me');
export const myRecordPdf = () => apiDownload('/records/me?format=pdf', 'my-record.pdf');

// Office
export const register = (p) => apiJSON(`/records${qs(p)}`);
export const exportRegister = (p, type) => apiDownload(`/records${qs({ ...p, page: undefined, format: type })}`, `student-records.${type}`);
export const studentRecord = (id) => apiJSON(`/records/students/${id}`);
export const studentRecordPdf = (id) => apiDownload(`/records/students/${id}?format=pdf`, 'student-record.pdf');
export const candidates = (p) => apiJSON(`/records/candidates${qs(p)}`);
export const promote = (b) => apiJSON('/records/promote', json('POST', b));
export const graduate = (b) => apiJSON('/records/graduate', json('POST', b));
export const setStanding = (id, b) => apiJSON(`/records/students/${id}/standing`, json('POST', b));

// Teacher
export const myClasses = () => apiJSON('/records/classes');
export const classReport = (id) => apiJSON(`/records/classes/${id}`);
export const classReportFile = (id, type) => apiDownload(`/records/classes/${id}?format=${type}`, `class-report.${type}`);
