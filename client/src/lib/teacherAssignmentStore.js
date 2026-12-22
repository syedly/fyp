import { apiJSON } from './api';

const base = '/teacher-assignments';

function qs(params = {}) {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') sp.set(k, v);
  });
  const s = sp.toString();
  return s ? `?${s}` : '';
}

/** Years, terms, faculties, departments and programs for the cascading selects. */
export const fetchOptions = () => apiJSON(`${base}/options`);
/** Curriculum courses of a program semester, with each section's offering and teachers. */
export const fetchCourses = (p) => apiJSON(`${base}/courses${qs(p)}`);
/** Eligible teachers for a course, ranked (specialty match, availability, workload). */
export const fetchTeachers = (p) => apiJSON(`${base}/teachers${qs(p)}`);
export const fetchWorkload = (teacherId) => apiJSON(`${base}/teachers/${teacherId}/workload`);
export const assignTeacher = (body) => apiJSON(base, { method: 'POST', body: JSON.stringify(body) });
export const cancelAssignment = (id) => apiJSON(`${base}/${id}`, { method: 'DELETE' });
/** Signed-in teacher's own active assignments. */
export const fetchMyAssignments = () => apiJSON(`${base}/my`);

/** Teacher profile: shared specialty list, and the academic part of one profile. */
export const fetchSpecialties = () => apiJSON('/admin/specialties').then((d) => d.items || []);
export const addSpecialty = (name) => apiJSON('/admin/specialties', { method: 'POST', body: JSON.stringify({ name }) });
export const updateTeacherAcademics = (profileId, body) => apiJSON(`/admin/faculty/${profileId}/academics`, {
  method: 'PATCH', body: JSON.stringify(body),
});

/** "3 (2+1)" style credit text. */
export function creditText(c) {
  if (!c) return '—';
  return `${c.total} (${c.theory}+${c.practical})`;
}

export function ordinal(n) {
  const v = Number(n);
  if (!v) return '';
  const s = ['th', 'st', 'nd', 'rd'];
  const m = v % 100;
  return `${v}${s[(m - 20) % 10] || s[m] || s[0]}`;
}
