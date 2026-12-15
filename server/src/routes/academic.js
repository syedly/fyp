const express = require('express');
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const requirePermission = require('../middleware/requirePermission');
const ac = require('../controllers/academicController');
const um = require('../controllers/userManagementController');

const router = express.Router();

router.use(requireAuth, requireRole('Admin'));

router.get('/lookups', requirePermission('admin.courses.view', 'admin.faculties.view', 'admin.departments.view', 'dept.courses.view'), ac.academicLookups);
router.get('/permissions-catalog', um.permissionCatalog);

/* Faculties */
router.get('/faculties', requirePermission('admin.faculties.view', 'dept.courses.view'), ac.listFaculties);
router.post('/faculties', requirePermission('admin.faculties.create'), ac.createFaculty);
router.patch('/faculties/:id', requirePermission('admin.faculties.edit'), ac.updateFaculty);
router.delete('/faculties/:id', requirePermission('admin.faculties.delete'), ac.deleteFaculty);

/* Departments */
router.get('/departments', requirePermission('admin.departments.view', 'dept.dashboard.view'), ac.listDepartments);
router.post('/departments', requirePermission('admin.departments.create'), ac.createDepartment);
router.patch('/departments/:id', requirePermission('admin.departments.edit'), ac.updateDepartment);
router.delete('/departments/:id', requirePermission('admin.departments.delete'), ac.deleteDepartment);

/* Programs */
router.get('/programs', requirePermission('admin.programs.view', 'dept.courses.view'), ac.listPrograms);
router.post('/programs', requirePermission('admin.programs.create'), ac.createProgram);
router.patch('/programs/:id', requirePermission('admin.programs.edit'), ac.updateProgram);
router.delete('/programs/:id', requirePermission('admin.programs.delete'), ac.deleteProgram);

/* Catalog courses */
router.get('/courses', requirePermission('admin.courses.view', 'dept.courses.view'), ac.listCatalogCourses);
router.get('/courses/:id', requirePermission('admin.courses.view', 'dept.courses.view'), ac.getCatalogCourse);
router.post('/courses', requirePermission('admin.courses.create', 'dept.courses.manage'), ac.createCatalogCourse);
router.patch('/courses/:id', requirePermission('admin.courses.edit', 'dept.courses.manage'), ac.updateCatalogCourse);
router.post('/courses/:id/archive', requirePermission('admin.courses.edit'), ac.archiveCatalogCourse);
router.post('/courses/:id/duplicate', requirePermission('admin.courses.create'), ac.duplicateCatalogCourse);
router.delete('/courses/:id', requirePermission('admin.courses.delete'), ac.deleteCatalogCourse);

/* Sessions */
router.get('/sessions', requirePermission('admin.sessions.view'), ac.listSessions);
router.post('/sessions', requirePermission('admin.sessions.create'), ac.createSession);
router.patch('/sessions/:id', requirePermission('admin.sessions.edit'), ac.updateSession);
router.delete('/sessions/:id', requirePermission('admin.sessions.delete'), ac.deleteSession);

/* Semesters */
router.get('/semesters', requirePermission('admin.semesters.view', 'admin.sessions.view'), ac.listSemesters);
router.post('/semesters', requirePermission('admin.semesters.create'), ac.createSemester);
router.patch('/semesters/:id', requirePermission('admin.semesters.edit'), ac.updateSemester);
router.delete('/semesters/:id', requirePermission('admin.semesters.delete'), ac.deleteSemester);

/* Sections */
router.get('/sections', requirePermission('admin.sections.view'), ac.listSections);
router.post('/sections', requirePermission('admin.sections.create'), ac.createSection);
router.patch('/sections/:id', requirePermission('admin.sections.edit'), ac.updateSection);
router.delete('/sections/:id', requirePermission('admin.sections.delete'), ac.deleteSection);

/* Offerings */
router.get('/offerings', requirePermission('admin.offerings.view', 'dept.offerings.view'), ac.listOfferings);
router.post('/offerings', requirePermission('admin.offerings.create'), ac.createOffering);
router.patch('/offerings/:id', requirePermission('admin.offerings.edit'), ac.updateOffering);
router.delete('/offerings/:id', requirePermission('admin.offerings.delete'), ac.deleteOffering);

/* Allocation */
router.get('/allocations', requirePermission('admin.allocation.view', 'dept.allocation.review'), ac.listAllocations);
router.post('/allocations', requirePermission('admin.allocation.manage'), ac.createAllocation);
router.delete('/allocations/:id', requirePermission('admin.allocation.manage'), ac.deleteAllocation);

/* Enrollment */
router.get('/enrollments', requirePermission('admin.enrollment.view'), ac.listEnrollments);
router.post('/enrollments', requirePermission('admin.enrollment.manage'), ac.createEnrollment);
router.patch('/enrollments/:id/drop', requirePermission('admin.enrollment.manage'), ac.dropEnrollment);

/* Users */
router.get('/users', requirePermission('admin.users.view', 'admin.teachers.view', 'admin.students.view'), um.listUsers);
router.post('/users', requirePermission('admin.users.create'), um.createUser);
router.patch('/users/:id', requirePermission('admin.users.edit'), um.updateUser);
router.post('/users/:id/reset-password', requirePermission('admin.users.edit'), um.resetPassword);

module.exports = router;
