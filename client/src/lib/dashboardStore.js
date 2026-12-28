// Role dashboards (UMS Phase 7): one call per role.
import { apiJSON } from './api';

// Shared by the student layout (sidebar + right panel) and the dashboard page, so a page view makes one request.
// Keyed by user so a different account never sees cached data; kept for 30 s.
let studentCache = null;
export function studentDashboard(userId, { fresh = false } = {}) {
  if (!fresh && studentCache && studentCache.userId === userId && Date.now() - studentCache.at < 30000) return studentCache.promise;
  const promise = apiJSON('/dashboard/student');
  studentCache = { userId, at: Date.now(), promise };
  promise.catch(() => { if (studentCache?.promise === promise) studentCache = null; });
  return promise;
}
export const studentCourse = (offeringId) => apiJSON(`/dashboard/student/courses/${offeringId}`);
export const teacherDashboard = () => apiJSON('/dashboard/teacher');
export const adminDashboard = () => apiJSON('/dashboard/admin');
export const setOnlineClass = (offeringId, url) => apiJSON(`/dashboard/teacher/offerings/${offeringId}/online-class`, {
  method: 'PATCH', body: JSON.stringify({ url }),
});

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** The first class of dash.nextClasses that is not over yet (by this device's clock). */
export function nextClassOf(dash) {
  const now = Date.now();
  return (dash?.nextClasses || []).find((c) => new Date(`${c.date}T00:00:00`).getTime() + c.endMin * 60000 > now) || null;
}
/** '2028-02-01' → "Today", "Tomorrow" or "Tue 1 Feb" (with the year when it is another year). */
export function classDay(iso) {
  const d = new Date(`${iso}T00:00:00`);
  const days = Math.round((d - new Date().setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
}
export const shortDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '');
export const dateTime = (d) => (d ? new Date(d).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
