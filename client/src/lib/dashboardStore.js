// Role dashboards (UMS Phase 7): one call per role.
import { apiJSON } from './api';

export const studentDashboard = () => apiJSON('/dashboard/student');
export const teacherDashboard = () => apiJSON('/dashboard/teacher');
export const adminDashboard = () => apiJSON('/dashboard/admin');
export const setOnlineClass = (offeringId, url) => apiJSON(`/dashboard/teacher/offerings/${offeringId}/online-class`, {
  method: 'PATCH', body: JSON.stringify({ url }),
});

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const shortDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '');
export const dateTime = (d) => (d ? new Date(d).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
export const money = (n) => `Rs ${Number(n || 0).toLocaleString('en-US')}`;
