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
export const clearStudentDashboard = () => { studentCache = null; };
export const teacherDashboard = () => apiJSON('/dashboard/teacher');
export const adminDashboard = () => apiJSON('/dashboard/admin');
export const setOnlineClass = (offeringId, url) => apiJSON(`/dashboard/teacher/offerings/${offeringId}/online-class`, {
  method: 'PATCH', body: JSON.stringify({ url }),
});

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const shortDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '');
export const dateTime = (d) => (d ? new Date(d).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
export const money = (n) => `Rs ${Number(n || 0).toLocaleString('en-US')}`;
