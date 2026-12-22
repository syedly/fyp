// Exam schedules (server: /api/exam-schedules) and improvement requests.
import { apiJSON } from './api';

const qs = (p = {}) => {
  const e = Object.entries(p).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return e.length ? `?${new URLSearchParams(e).toString()}` : '';
};
const json = (method, body) => ({ method, body: JSON.stringify(body) });

export const listSchedules = (p) => apiJSON(`/exam-schedules${qs(p)}`);
export const createSchedule = (b) => apiJSON('/exam-schedules', json('POST', b));
export const updateSchedule = (id, b) => apiJSON(`/exam-schedules/${id}`, json('PATCH', b));
export const publishSchedule = (id) => apiJSON(`/exam-schedules/${id}/publish`, { method: 'POST' });
export const cancelSchedule = (id, reason) => apiJSON(`/exam-schedules/${id}/cancel`, json('POST', { reason }));
export const deleteSchedule = (id) => apiJSON(`/exam-schedules/${id}`, { method: 'DELETE' });

// Improvement requests
export const improvementEligible = () => apiJSON('/improvements/eligible');
export const myImprovements = () => apiJSON('/improvements/mine');
export const requestImprovement = (resultId) => apiJSON('/improvements', json('POST', { resultId }));
export const withdrawImprovement = (id) => apiJSON(`/improvements/${id}/cancel`, { method: 'POST' });
export const listImprovements = (p) => apiJSON(`/improvements${qs(p)}`);
export const approveImprovement = (id) => apiJSON(`/improvements/${id}/approve`, { method: 'POST' });
export const rejectImprovement = (id, reason) => apiJSON(`/improvements/${id}/reject`, json('POST', { reason }));
export const recordImprovement = (id, b) => apiJSON(`/improvements/${id}/result`, json('POST', b));
