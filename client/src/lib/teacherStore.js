import { apiJSON } from './api';

/** Notify layout/dashboard that teacher tools data changed. */
export function notifyTeacherStore() {
  window.dispatchEvent(new Event('feham:teacher-store'));
}

function settingsKey(uid) {
  return `feham.teacher.${uid}.settings`;
}

export function getSettings(uid) {
  try {
    const raw = localStorage.getItem(settingsKey(uid));
    return raw
      ? JSON.parse(raw)
      : { emailAlerts: true, quizAlerts: true, attendanceAlerts: true };
  } catch {
    return { emailAlerts: true, quizAlerts: true, attendanceAlerts: true };
  }
}

export function saveSettings(uid, settings) {
  localStorage.setItem(settingsKey(uid), JSON.stringify(settings));
}

export async function fetchTeacherProfile() {
  return apiJSON('/teacher/me');
}

export async function fetchDashboardExtras() {
  return apiJSON('/teacher/dashboard-extras');
}

export async function fetchTimetable() {
  const data = await apiJSON('/teacher/timetable');
  return (data.slots || []).map(normalizeSlot);
}

export async function createTimetableSlot(payload) {
  const data = await apiJSON('/teacher/timetable', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  notifyTeacherStore();
  return normalizeSlot(data.slot);
}

export async function deleteTimetableSlot(id) {
  await apiJSON(`/teacher/timetable/${id}`, { method: 'DELETE' });
  notifyTeacherStore();
}

export async function fetchLeaves() {
  const data = await apiJSON('/teacher/leaves');
  return (data.leaves || []).map(normalizeLeave);
}

export async function createLeave(payload) {
  const data = await apiJSON('/teacher/leaves', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  notifyTeacherStore();
  return normalizeLeave(data.leave);
}

export async function updateLeaveStatus(id, status) {
  const data = await apiJSON(`/teacher/leaves/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  notifyTeacherStore();
  return normalizeLeave(data.leave);
}

function normalizeSlot(s) {
  if (!s) return s;
  return {
    id: s._id || s.id,
    _id: s._id || s.id,
    courseId: s.courseId,
    title: s.title,
    time: s.time,
    room: s.room,
    day: s.day,
  };
}

function normalizeLeave(l) {
  if (!l) return l;
  return {
    id: l._id || l.id,
    _id: l._id || l.id,
    studentName: l.studentName,
    courseTitle: l.courseTitle,
    reason: l.reason,
    from: l.from,
    to: l.to,
    status: l.status,
    createdAt: l.createdAt,
  };
}

/* Legacy sync helpers kept so old imports don't crash during HMR; prefer async API above. */
export function getTimetable() {
  return [];
}
export function saveTimetable() {}
export function getLeaves() {
  return [];
}
export function saveLeaves() {}
