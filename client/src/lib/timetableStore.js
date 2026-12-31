import { apiJSON, apiDownload, apiFetch, publicMediaUrl } from './api';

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
/** The student's own timetable in the printed layout: { university, student, terms: [...] }. */
export const mySheet = () => apiJSON('/timetable/my/sheet');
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
/** Can this offering meet at the office's own time? { available, conflicts, rooms } (the same checks as saving). */
export const checkTime = (p) => apiJSON(`/timetable/check-time${qs(p)}`);
/** The 14 dated classes of a course: { plan, slot, classes, makeups, summary }. */
export const classPlan = (offeringId) => apiJSON(`/timetable/class-plan/${offeringId}`);
/** Regular classes done, cancelled, pending and makeups of every course in view (admin: filters and pages; teacher, student: own). */
export const progress = (p) => apiJSON(`/timetable/progress${qs(p)}`);
export const publishSchedule = (b) => apiJSON('/timetable/publish', send('POST', b));
export const autoSchedule = (b) => apiJSON('/timetable/auto-schedule', send('POST', b));
/** Program sheet: every semester of one degree in a term (printed-timetable layout). */
export const programSheet = (p) => apiJSON(`/timetable/sheet${qs(p)}`);
/** Merges same-teacher classes of the same course, then places every unscheduled class as drafts. */
export const autoGenerate = (b) => apiJSON('/timetable/auto-generate', send('POST', b));
/** Autopilot for one degree and term: { semesterId, programId, openSemesters: [n], assignTeachers, generate }. */
export const autopilot = (b) => apiJSON('/timetable/autopilot', send('POST', b));

/** The program timetable PDF (A4). semesters: 'all' or a list of semester numbers; layout: 'pages' or 'one' (fit on one page). */
const sheetPdfPath = ({ semesterId, programId, semesters, layout }) => `/timetable/sheet/pdf${qs({ semesterId, programId, semesters: Array.isArray(semesters) ? semesters.join(',') : semesters || 'all', layout })}`;
export const downloadSheetPdf = (p) => apiDownload(sheetPdfPath(p), 'timetable.pdf');
const mySheetPdfPath = (semesterId) => `/timetable/my/sheet/pdf${qs({ semesterId })}`;
export const downloadMySheet = (semesterId) => apiDownload(mySheetPdfPath(semesterId), 'my-timetable.pdf');
/** Classes, makeup classes and exams as a file to import by hand. */
export const downloadMyCalendar = () => apiDownload('/timetable/my/calendar.ics', 'feham-timetable.ics');
const FEED_SERVER = import.meta.env.VITE_PUBLIC_SERVER_URL;
/**
 * The student's calendar link and where to add it. Google and Outlook read the link from their own servers, so on a
 * developer's computer it must name the public server (VITE_PUBLIC_SERVER_URL); `reachable` says whether it does.
 */
export async function myCalendarLink(renew = false) {
  const { path } = await apiJSON('/timetable/my/calendar-link', send('POST', renew ? { renew } : {}));
  const url = FEED_SERVER ? `${FEED_SERVER.replace(/\/$/, '')}${path}` : publicMediaUrl(path);
  const app = url.replace(/^https?:/, 'webcal:');
  return {
    url,
    app,
    google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(app)}`,
    outlook: `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(url)}&name=${encodeURIComponent('Feham timetable')}`,
    reachable: url.startsWith('https:'),
  };
}
/** Opens the browser's print dialog for the same PDF (a hidden frame), so the printout matches the download. */
export const printSheetPdf = (p) => printPdf(sheetPdfPath(p));
async function printPdf(path) {
  const res = await apiFetch(path);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Print failed (HTTP ${res.status})`);
  }
  const url = URL.createObjectURL(await res.blob());
  const frame = Object.assign(document.createElement('iframe'), { src: url, title: 'Timetable print' });
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '1px', height: '1px', border: '0', opacity: '0' });
  document.body.appendChild(frame);
  await new Promise((resolve) => { frame.onload = resolve; setTimeout(resolve, 4000); });
  try {
    frame.contentWindow.focus();
    frame.contentWindow.print();
  } catch {
    window.open(url, '_blank', 'noopener'); // a browser that cannot print a framed PDF shows it in a tab instead
  }
  setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 60000);
}
/** Same course, different teachers: the chosen teacher takes every section, then one merged class. */
export const mergeSuggestion = (b) => apiJSON('/timetable/merge-suggestion', send('POST', b));
export const unmerge = (id, reason) => apiJSON(`/merged-classes/${id}/unmerge`, send('POST', { confirm: true, reason }));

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

// Cancelled classes and their makeup
export const listMissed = (p) => apiJSON(`/makeup/missed${qs(p)}`);
export const cancelClass = (b) => apiJSON('/makeup/missed', send('POST', b));
export const checkMissed = (id, b) => apiJSON(`/makeup/missed/${id}/check`, send('POST', b));
export const scheduleMissed = (id, b) => apiJSON(`/makeup/missed/${id}/schedule`, send('POST', b));
export const restoreMissed = (id) => apiJSON(`/makeup/missed/${id}/restore`, send('POST'));

export const MISSED_STATUSES = ['Makeup Required', 'Makeup Scheduled', 'Makeup Completed'];
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MAKEUP_STATUSES = ['Pending', 'Under Review', 'Approved', 'Rejected', 'Scheduled', 'Completed', 'Cancelled'];
/** 'HH:MM' <-> minutes after midnight. */
export const toMin = (hhmm) => { const [h, m] = String(hhmm || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
export const toHHMM = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
export const clock = (m) => { const h = Math.floor(m / 60); return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
/** Whole slots of a day: the shift's own, or that day's slots when the shift does not teach then (same rule as the server). */
export function slotsOn(shifts, shift, isoDate) {
  if (!shifts || !isoDate) return [];
  const day = new Date(`${isoDate}T00:00:00Z`).getUTCDay();
  const own = shifts[shift] || shifts.Regular;
  if (own.days.some((d) => d.day === day)) return own.slots;
  return (day === 0 ? shifts.Weekend : shifts.Regular).slots;
}
export const isoToday = () => new Date().toISOString().slice(0, 10);
export const fmtDate = (iso) => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');
