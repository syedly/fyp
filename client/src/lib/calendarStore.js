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

/** Whom an event is for: "Everyone", "You", "Students · Faculty of Computing". */
export const forWhom = (e) => [e.audience === 'All' ? 'Everyone' : e.audience, e.scope?.label].filter(Boolean).join(' · ');

/** What an event can be limited to: level → the id it sends and the list (academic lookups) it is chosen from. */
export const SCOPES = {
  university: { label: 'Whole university' },
  faculty: { label: 'One faculty', field: 'facultyId', list: 'faculties', name: (x) => x.name },
  department: { label: 'One department', field: 'departmentId', list: 'departments', name: (x) => x.name },
  program: { label: 'One degree program', field: 'programId', list: 'programs', name: (x) => `${x.code} · ${x.name}` },
  class: { label: 'One class section', field: 'sectionId', list: 'sections', name: (x) => x.name },
  course: { label: 'One course', field: 'courseId', list: 'courses', name: (x) => `${x.code} ${x.title}` },
};

/** Colour family per event type (dots, chips and the legend use the same one). */
export const TYPE_TONE = {
  'Midterm Exam': 'exam', 'Final Exam': 'exam', 'Improvement Exam': 'exam', 'Makeup Exam': 'exam', Exam: 'exam',
  'Classes Begin': 'semester', 'Semester Start': 'semester', 'Semester End': 'semester', Semester: 'semester',
  Holiday: 'holiday',
  Announcement: 'announce',
  Deadline: 'deadline',
  Class: 'class', 'Cancelled Class': 'cancelled', 'Makeup Class': 'makeup',
};
export const toneOf = (type) => TYPE_TONE[type] || 'event';
export const TONE_LABELS = [['exam', 'Exams'], ['semester', 'Semester'], ['holiday', 'Holidays'], ['class', 'Classes'], ['cancelled', 'Cancelled classes'], ['makeup', 'Makeup classes'], ['announce', 'Announcements'], ['deadline', 'Deadlines'], ['event', 'Events']];
