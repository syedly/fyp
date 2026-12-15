import { apiJSON } from './api';

export function fetchAdminStats() {
  return apiJSON('/admin/stats');
}

export function fetchAdminExtras() {
  return apiJSON('/admin/dashboard-extras');
}

export function fetchFacultyList() {
  return apiJSON('/admin/faculty').then((d) => d.faculty || []);
}

export function createFaculty(payload) {
  return apiJSON('/admin/faculty', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateFaculty(id, payload) {
  return apiJSON(`/admin/faculty/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function deleteFaculty(id) {
  return apiJSON(`/admin/faculty/${id}`, { method: 'DELETE' });
}
