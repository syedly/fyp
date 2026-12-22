import { apiJSON, apiDownload } from './api';

const base = '/merged-classes';

function qs(params = {}) {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') sp.set(k, v);
  });
  const s = sp.toString();
  return s ? `?${s}` : '';
}
const send = (method, path, body) => apiJSON(`${base}${path}`, { method, body: JSON.stringify(body) });

/* Office */
export const fetchOptions = () => apiJSON(`${base}/options`);
export const fetchList = (p) => apiJSON(`${base}${qs(p)}`);
/** Offerings of a term with a quick compatibility note against the first chosen offering. */
export const fetchOfferings = (p) => apiJSON(`${base}/offerings${qs(p)}`);
export const preview = (body) => send('POST', '/preview', body);
export const createMerge = (body) => send('POST', '', body);
export const updateMerge = (id, body) => send('PATCH', `/${id}`, body);
export const unmerge = (id, reason) => send('POST', `/${id}/unmerge`, { confirm: true, reason });

/* Office or the class's teacher */
export const fetchClass = (id, p) => apiJSON(`${base}/${id}${qs(p)}`);
export const fetchMine = () => apiJSON(`${base}/teacher/mine`);
export const fetchAttendance = (id, date) => apiJSON(`${base}/${id}/attendance${qs({ date })}`);
export const saveAttendance = (id, body) => send('POST', `/${id}/attendance`, body);
export const fetchReport = (id, p) => apiJSON(`${base}/${id}/attendance/report${qs(p)}`);
export const fetchExams = (id) => apiJSON(`${base}/${id}/exams`);
export const fetchMarks = (id, key) => apiJSON(`${base}/${id}/exams/sheet${qs({ key })}`);
export const saveMarks = (id, body) => send('PUT', `/${id}/exams/sheet`, body);

/** Downloads the attendance report as CSV or Excel. */
export const downloadReport = (id, type = 'csv', p = {}) => apiDownload(`${base}/${id}/attendance/report${qs({ ...p, format: type === 'xlsx' ? 'xlsx' : 'csv' })}`, `merged-class-attendance.${type === 'xlsx' ? 'xlsx' : 'csv'}`);

export const scheduleText = (s) => (s ? `${s.dayName} ${s.time}${s.room ? ` · room ${s.room.roomNumber}` : ''}` : 'Not on the timetable');
export const creditText = (c) => (c?.creditHours == null ? '—' : `${c.creditHours} (${c.theory ?? 0}+${c.practical ?? 0})`);
export const groupLabel = (o) => `${o.program?.code ? `${o.program.code} · ` : ''}${o.label}`;
