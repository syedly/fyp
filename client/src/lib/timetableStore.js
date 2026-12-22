import { apiJSON, apiDownload } from './api';

/** Timetable, classrooms, syllabus and makeup classes (spec v2 Phase 9). */
function qs(params = {}) {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') sp.set(k, v); });
  const s = sp.toString();
  return s ? `?${s}` : '';
}
const send = (method, body) => ({ method, body: JSON.stringify(body || {}) });

// Timetable + classrooms
export const slots = () => apiJSON('/timetable/slots');
export const calendar = (semesterId) => apiJSON(`/timetable/calendar${qs({ semesterId })}`);
export const myTimetable = () => apiJSON('/timetable/my');
export const listClassrooms = (p) => apiJSON(`/timetable/classrooms${qs(p)}`);
export const createClassroom = (b) => apiJSON('/timetable/classrooms', send('POST', b));
export const updateClassroom = (id, b) => apiJSON(`/timetable/classrooms/${id}`, send('PATCH', b));
export const classroomSchedule = (id) => apiJSON(`/timetable/classrooms/${id}/schedule`);
export const listSchedule = (p) => apiJSON(`/timetable/schedule${qs(p)}`);
export const schedulable = (p) => apiJSON(`/timetable/offerings${qs(p)}`);
export const grid = (offeringId, weekOf) => apiJSON(`/timetable/grid${qs({ offeringId, weekOf })}`);
export const createSchedule = (b) => apiJSON('/timetable/schedule', send('POST', b));
export const updateSchedule = (id, b) => apiJSON(`/timetable/schedule/${id}`, send('PATCH', b));
export const deleteSchedule = (id) => apiJSON(`/timetable/schedule/${id}`, { method: 'DELETE' });
export const checkTime = (p) => apiJSON(`/timetable/check-time${qs(p)}`);
export const publishSchedule = (b) => apiJSON('/timetable/publish', send('POST', b));
export const autoSchedule = (b) => apiJSON('/timetable/auto-schedule', send('POST', b));

// Syllabus
export const courseSyllabus = (courseId) => apiJSON(`/academic/courses/${courseId}/syllabus`);
export const saveCourseSyllabus = (courseId, b) => apiJSON(`/academic/courses/${courseId}/syllabus`, send('PUT', b));
export const offeringSyllabus = (offeringId) => apiJSON(`/syllabus/offerings/${offeringId}`);
export const setTopic = (offeringId, topicId, status) => apiJSON(`/syllabus/offerings/${offeringId}/topics/${topicId}`, send('PATCH', { status }));
export const mySyllabus = () => apiJSON('/syllabus/my');
export const syllabusProgress = (p) => apiJSON(`/syllabus/progress${qs(p)}`);

// Makeup classes
export const makeupContext = () => apiJSON('/makeup/context');
export const createMakeup = (b) => apiJSON('/makeup/requests', send('POST', b));
export const listMakeup = (p) => apiJSON(`/makeup/requests${qs(p)}`);
export const getMakeup = (id) => apiJSON(`/makeup/requests/${id}`);
export const reviewMakeup = (id, b) => apiJSON(`/makeup/requests/${id}/review`, send('POST', b));
export const decideMakeup = (id, b) => apiJSON(`/makeup/requests/${id}/decide`, send('POST', b));
export const cancelMakeup = (id, reason) => apiJSON(`/makeup/requests/${id}/cancel`, send('POST', { reason }));
export const previewMakeup = (id, b) => apiJSON(`/makeup/requests/${id}/preview`, send('POST', b));
export const scheduleMakeup = (id, b) => apiJSON(`/makeup/requests/${id}/sessions`, send('POST', b));
export const listSessions = (p) => apiJSON(`/makeup/sessions${qs(p)}`);
export const getSession = (id) => apiJSON(`/makeup/sessions/${id}`);
export const rescheduleSession = (id, b) => apiJSON(`/makeup/sessions/${id}`, send('PATCH', b));
export const cancelSession = (id, reason) => apiJSON(`/makeup/sessions/${id}/cancel`, send('POST', { reason }));
export const saveAttendance = (id, records) => apiJSON(`/makeup/sessions/${id}/attendance`, send('PUT', { records }));
export const completeSession = (id, b) => apiJSON(`/makeup/sessions/${id}/complete`, send('POST', b));
export const makeupReport = (type = 'csv') => apiDownload(`/makeup/report.csv${type === 'xlsx' ? '?format=xlsx' : ''}`, `makeup-classes.${type}`);

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MAKEUP_STATUSES = ['Pending', 'Under Review', 'Approved', 'Rejected', 'Scheduled', 'Completed', 'Cancelled'];
/** 'HH:MM' <-> minutes after midnight. */
export const toMin = (hhmm) => { const [h, m] = String(hhmm || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
export const toHHMM = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
export const clock = (m) => { const h = Math.floor(m / 60); return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
export const isoToday = () => new Date().toISOString().slice(0, 10);
export const fmtDate = (iso) => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');
