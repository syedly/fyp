import { apiJSON } from './api';

/** University calendar: events from the office, semester dates and the settings list (one feed for every role). */
function qs(params = {}) {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v) sp.set(k, v); });
  const s = sp.toString();
  return s ? `?${s}` : '';
}
const send = (method, body) => ({ method, body: JSON.stringify(body || {}) });

export const listEvents = (from, to) => apiJSON(`/calendar/events${qs({ from, to })}`);
export const createEvent = (b) => apiJSON('/calendar/events', send('POST', b));
export const updateEvent = (id, b) => apiJSON(`/calendar/events/${id}`, send('PATCH', b));
export const deleteEvent = (id) => apiJSON(`/calendar/events/${id}`, { method: 'DELETE' });

/** YYYY-MM-DD of a local date. */
export const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Events covering one day (multi-day events count on every day of their range). */
export const eventsOn = (events, day) => events.filter((e) => e.start <= day && e.end >= day);

const DATE_FMT = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const fmtDay = (iso) => DATE_FMT.format(new Date(`${iso}T00:00:00Z`));
export const fmtRange = (e) => (e.start === e.end ? fmtDay(e.start) : `${fmtDay(e.start)} – ${fmtDay(e.end)}`);
export function fmtTime(e) {
  const t = (v) => { const [h, m] = v.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
  if (!e.startTime) return '';
  return e.endTime ? `${t(e.startTime)} – ${t(e.endTime)}` : t(e.startTime);
}

/** Colour family per event type (dots, chips and the legend use the same one). */
export const TYPE_TONE = {
  'Midterm Exam': 'exam', 'Final Exam': 'exam', 'Improvement Exam': 'exam', 'Makeup Exam': 'exam', Exam: 'exam',
  'Semester Start': 'semester', 'Semester End': 'semester', Semester: 'semester',
  Holiday: 'holiday',
  Announcement: 'announce',
  Deadline: 'deadline',
};
export const toneOf = (type) => TYPE_TONE[type] || 'event';
export const TONE_LABELS = [['exam', 'Exams'], ['semester', 'Semester'], ['holiday', 'Holidays'], ['announce', 'Announcements'], ['deadline', 'Deadlines'], ['event', 'Events']];
