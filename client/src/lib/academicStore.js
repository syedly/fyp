import { apiJSON } from './api';

const base = '/academic';

export const fetchLookups = () => apiJSON(`${base}/lookups`);
export const fetchPermissionCatalog = () => apiJSON(`${base}/permissions-catalog`);

function qs(params = {}) {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') sp.set(k, v);
  });
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export const listFaculties = (p) => apiJSON(`${base}/faculties${qs(p)}`);
export const createFaculty = (body) => apiJSON(`${base}/faculties`, { method: 'POST', body: JSON.stringify(body) });
export const updateFaculty = (id, body) => apiJSON(`${base}/faculties/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteFaculty = (id) => apiJSON(`${base}/faculties/${id}`, { method: 'DELETE' });

export const listDepartments = (p) => apiJSON(`${base}/departments${qs(p)}`);
export const createDepartment = (body) => apiJSON(`${base}/departments`, { method: 'POST', body: JSON.stringify(body) });
export const updateDepartment = (id, body) => apiJSON(`${base}/departments/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteDepartment = (id) => apiJSON(`${base}/departments/${id}`, { method: 'DELETE' });

export const listPrograms = (p) => apiJSON(`${base}/programs${qs(p)}`);
export const createProgram = (body) => apiJSON(`${base}/programs`, { method: 'POST', body: JSON.stringify(body) });
export const updateProgram = (id, body) => apiJSON(`${base}/programs/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteProgram = (id) => apiJSON(`${base}/programs/${id}`, { method: 'DELETE' });

export const listCatalogCourses = (p) => apiJSON(`${base}/courses${qs(p)}`);
export const getCatalogCourse = (id) => apiJSON(`${base}/courses/${id}`);
export const createCatalogCourse = (body) => apiJSON(`${base}/courses`, { method: 'POST', body: JSON.stringify(body) });
export const updateCatalogCourse = (id, body) => apiJSON(`${base}/courses/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const archiveCatalogCourse = (id) => apiJSON(`${base}/courses/${id}/archive`, { method: 'POST', body: '{}' });
export const duplicateCatalogCourse = (id) => apiJSON(`${base}/courses/${id}/duplicate`, { method: 'POST', body: '{}' });
export const deleteCatalogCourse = (id) => apiJSON(`${base}/courses/${id}`, { method: 'DELETE' });

export const listSessions = (p) => apiJSON(`${base}/sessions${qs(p)}`);
export const createSession = (body) => apiJSON(`${base}/sessions`, { method: 'POST', body: JSON.stringify(body) });
export const updateSession = (id, body) => apiJSON(`${base}/sessions/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteSession = (id) => apiJSON(`${base}/sessions/${id}`, { method: 'DELETE' });
export const generateTerms = (count = 1) => apiJSON(`${base}/sessions/generate`, { method: 'POST', body: JSON.stringify({ count }) });
export const sessionAction = (id, action, extra = {}) => apiJSON(`${base}/sessions/${id}/status`, { method: 'POST', body: JSON.stringify({ action, ...extra }) });
export const getSystemSettings = () => apiJSON('/settings');
export const saveSystemSettings = (patch) => apiJSON('/settings', { method: 'PATCH', body: JSON.stringify(patch) });
export const listBatches = (p) => apiJSON(`${base}/batches${qs(p)}`);
export const batchStudents = (id) => apiJSON(`${base}/batches/${id}/students`);
export const correctRollNumber = (id, rollNumber, reason) => apiJSON(`${base}/students/${id}/roll-number`, { method: 'POST', body: JSON.stringify({ rollNumber, reason }) });
export const sessionRolloverPreview = (id) => apiJSON(`${base}/sessions/${id}/rollover`);
export const rolloverSession = (id) => apiJSON(`${base}/sessions/${id}/rollover`, { method: 'POST' });

export const getCurriculum = (programId) => apiJSON(`${base}/curriculum${qs({ programId })}`);
export const addCurriculumCourse = (body) => apiJSON(`${base}/curriculum`, { method: 'POST', body: JSON.stringify(body) });
export const updateCurriculumCourse = (id, body) => apiJSON(`${base}/curriculum/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const removeCurriculumCourse = (id) => apiJSON(`${base}/curriculum/${id}`, { method: 'DELETE' });
export const offerSemester = (body) => apiJSON(`${base}/curriculum/offer`, { method: 'POST', body: JSON.stringify(body) });

export const listSections = (p) => apiJSON(`${base}/sections${qs(p)}`);
export const createSection = (body) => apiJSON(`${base}/sections`, { method: 'POST', body: JSON.stringify(body) });
export const updateSection = (id, body) => apiJSON(`${base}/sections/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteSection = (id) => apiJSON(`${base}/sections/${id}`, { method: 'DELETE' });
/** Divide a section in two / join one section into another (see server services/sectionSplit). */
export const sectionSplitPreview = (id, order = 'roll') => apiJSON(`${base}/sections/${id}/split${qs({ order })}`);
export const splitSection = (id, body) => apiJSON(`${base}/sections/${id}/split`, { method: 'POST', body: JSON.stringify(body) });
export const joinSection = (id, intoSectionId, name) => apiJSON(`${base}/sections/${id}/join`, { method: 'POST', body: JSON.stringify({ intoSectionId, ...(name ? { name } : {}) }) });

export const listOfferings = (p) => apiJSON(`${base}/offerings${qs(p)}`);
export const createOffering = (body) => apiJSON(`${base}/offerings`, { method: 'POST', body: JSON.stringify(body) });
export const updateOffering = (id, body) => apiJSON(`${base}/offerings/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteOffering = (id) => apiJSON(`${base}/offerings/${id}`, { method: 'DELETE' });

export const listAllocations = (p) => apiJSON(`${base}/allocations${qs(p)}`);
export const createAllocation = (body) => apiJSON(`${base}/allocations`, { method: 'POST', body: JSON.stringify(body) });
export const deleteAllocation = (id) => apiJSON(`${base}/allocations/${id}`, { method: 'DELETE' });

export const listEnrollments = (p) => apiJSON(`${base}/enrollments${qs(p)}`);
export const createEnrollment = (body) => apiJSON(`${base}/enrollments`, { method: 'POST', body: JSON.stringify(body) });
export const dropEnrollment = (id) => apiJSON(`${base}/enrollments/${id}/drop`, { method: 'PATCH', body: '{}' });

export const listUsers = (p) => apiJSON(`${base}/users${qs(p)}`);
export const suggestEmail = (params) => apiJSON(`${base}/users/suggest-email${qs(params)}`);
export const createUser = (body) => apiJSON(`${base}/users`, { method: 'POST', body: JSON.stringify(body) });
export const updateUser = (id, body) => apiJSON(`${base}/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
// Leave password empty to have the server generate a one-time password (returned as temporaryPassword).
export const resetUserPassword = (id, password) => apiJSON(`${base}/users/${id}/reset-password`, {
  method: 'POST',
  body: JSON.stringify(password ? { password } : {}),
});
export const setUserStatus = (id, status, reason = '') => apiJSON(`${base}/users/${id}/status`, {
  method: 'PATCH',
  body: JSON.stringify({ status, reason }),
});

export const listAuditLogs = (p) => apiJSON(`/audit-logs${qs(p)}`);
export const auditExportPath = (p) => `/audit-logs/export${qs(p)}`;
