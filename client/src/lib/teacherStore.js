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
