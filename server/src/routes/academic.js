const express = require('express');
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission, requireActiveAdmin } = require('../middleware/requirePermission');
const { validate, body, query, idParam, oneOf, intIn } = require('../middleware/validate');
const { plainQuery, str, id, ids, strs, num, date, bool, status } = require('../middleware/fieldRules');
const { SUB_ADMIN_OFFICES } = require('../constants/permissions');
const { scopeParam } = require('../services/adminScope');
const ac = require('../controllers/academicController');
const um = require('../controllers/userManagementController');
const bc = require('../controllers/batchController');

const router = express.Router();

router.use(requireAuth, requireRole('Admin'), plainQuery);
// Every :id route validates the id (400 instead of a cast error) plus its body rules.
const withId = (...chains) => validate(idParam('id'), ...chains);

const ACTIVE = ['Active', 'Inactive', 'Archived'];
const TERM = ['Upcoming', 'Active', 'Completed', 'Archived', 'Cancelled'];

const facultyRules = [str('name', 120), str('code', 20), str('description', 2000), str('deanName', 120), status(ACTIVE)];
const departmentRules = [str('name', 120), str('code', 20), id('facultyId'), str('description', 2000), id('coordinatorId'), status(ACTIVE)];
const programRules = [
  str('name', 160), str('code', 20), id('departmentId'),
  oneOf('degreeLevel', ['BS', 'MS', 'PhD', 'Associate', 'Diploma', 'Other'], { optional: true }),
  num('durationYears', 1, 10), num('totalSemesters', 1, 20), str('description', 2000), status(ACTIVE),
];
const courseRules = [
  str('code', 20), str('title', 200), str('shortName', 60), str('description', 4000), str('category', 80),
  oneOf('level', ['Undergraduate', 'Graduate', 'Doctoral', 'Other'], { optional: true }),
  oneOf('courseType', ['Core', 'Elective', 'General Education', 'University Required'], { optional: true }),
  id('facultyId'), id('departmentId'), ...ids('programIds'), ...ids('prerequisites'),
  num('recommendedSemester', 1, 20), num('creditHours', 0, 30), num('theoryCreditHours', 0, 30),
  num('labCreditHours', 0, 30), num('durationWeeks', 1, 60), ...strs('learningOutcomes', 500),
  str('objectives', 4000), str('recommendedBooks', 4000), str('referenceMaterials', 4000), str('assessmentCriteria', 4000),
  status(['Active', 'Inactive', 'Archived']),
];
const termCalendarRules = [
  date('registrationStart'), date('registrationEnd'),
  num('totalWeeks', 1, 30), num('midtermEndWeek', 1, 29), date('classesStart'), date('finalClassesStart'), date('midtermExamStart'), date('midtermExamEnd'), date('finalExamStart'), date('finalExamEnd'),
  body('holidays').optional().isArray({ max: 100 }).withMessage('must be a list'), body('holidays.*.date').isISO8601().withMessage('must be a date'), str('holidays.*.name', 120),
  body('prepDays').optional().isArray({ max: 100 }).withMessage('must be a list'), body('prepDays.*.date').isISO8601().withMessage('must be a date'), str('prepDays.*.name', 120),
];
const sessionRules = [
  str('name', 120), oneOf('season', ['Fall', 'Spring'], { optional: true }), num('startYear', 2000, 2100), num('year', 2000, 2100), str('description', 500), oneOf('admissionStatus', ['Open', 'Closed'], { optional: true }),
  date('startDate'), date('endDate'), status(TERM), ...termCalendarRules,
];
const semesterRules = [str('name', 120), id('sessionId'), num('semesterNumber', 1, 20), date('startDate'), date('endDate'), status(TERM), ...termCalendarRules];
const sectionRules = [str('name', 60), id('programId'), id('sessionId'), id('semesterId'), num('maxCapacity', 1, 1000), num('semesterNumber', 1, 20), oneOf('shift', ['Regular', 'Weekend'], { optional: true }), status(ACTIVE)];
const offeringRules = [
  id('catalogCourseId'), id('sessionId'), id('semesterId'), id('programId'), id('sectionId'), ...ids('sectionIds', 20), id('teacherId'),
  oneOf('teachingType', ['Theory', 'Lab', 'Both'], { optional: true }), str('scheduleNote', 300),
  status(['Planned', 'Active', 'Completed', 'Cancelled', 'Archived']), bool('overrideWorkload'), str('overrideReason', 300),
];
const allocationRules = [
  id('offeringId'), id('teacherId'), oneOf('teachingType', ['Theory', 'Lab', 'Both'], { optional: true }),
  str('scheduleNote', 300), id('sessionId'), id('semesterId'), id('programId'), id('sectionId'),
  oneOf('instructorRole', ['Primary', 'Assistant'], { optional: true }), bool('overrideWorkload'), str('overrideReason', 300),
];
const enrollmentRules = [id('studentId'), id('offeringId'), id('sessionId'), id('semesterId'), id('programId'), id('sectionId')];

const USER_STATUS = ['Active', 'Inactive', 'Suspended'];
// Teachers and students get an official email made from their name, so only admin accounts send one when created.
const emailRule = (field) => body(field).optional({ values: 'falsy' }).isString().withMessage('must be text').bail().trim().isEmail().withMessage('must be a valid email').isLength({ max: 254 });
const userRules = (creating) => [
  id('admissionSessionId'),
  str('name', 100), str('firstName', 60), str('middleName', 60), str('lastName', 60),
  emailRule('email'), emailRule('personalEmail'),
  body('password').optional({ values: 'falsy' }).isString().withMessage('must be text').bail()
    .isLength({ max: 128 }).withMessage('must be at most 128 characters'), // policy checked in the controller
  oneOf('role', ['Admin', 'Teacher', 'Student'], { optional: !creating }),
  body('adminType').optional({ values: 'null' }).isIn(['SuperAdmin', 'SubAdmin', 'DepartmentCoordinator', 'FacultyDean', '']).withMessage('is not a valid admin type'),
  body('subAdminOffice').optional({ values: 'null' }).isIn([...SUB_ADMIN_OFFICES, '']).withMessage(`must be one of: ${SUB_ADMIN_OFFICES.join(', ')}`),
  ...strs('permissions', 80, 300),
  id('departmentId'), id('facultyId'), id('programId'), id('sectionId'), num('currentSemester', 1, 20),
  body('username').optional({ values: 'falsy' }).isString().withMessage('must be text').bail().trim()
    .matches(/^[A-Za-z0-9][A-Za-z0-9._-]{2,39}$/).withMessage('must be 3–40 letters, numbers, dots, dashes or underscores'),
  str('employeeId', 40), str('designation', 100),
  body('phone').optional({ values: 'falsy' }).isString().withMessage('must be text').bail().trim().matches(/^[+0-9][0-9 ()-]{6,29}$/).withMessage('must be a valid phone number'),
  oneOf('academicStatus', ['Active', 'Graduated', 'Withdrawn', 'Suspended'], { optional: true }),
  oneOf('status', USER_STATUS, { optional: true }),
  bool('mustChangePassword'),
];

router.get('/lookups', requireActiveAdmin, ac.academicLookups);
router.get('/permissions-catalog', requireActiveAdmin, um.permissionCatalog);

/* Faculties */
router.get('/faculties', requirePermission('admin.faculties.view', 'dept.courses.view'), ac.listFaculties);
router.post('/faculties', requirePermission('admin.faculties.create'), validate(...facultyRules), ac.createFaculty);
router.patch('/faculties/:id', requirePermission('admin.faculties.edit'), withId(...facultyRules), ac.updateFaculty);
router.delete('/faculties/:id', requirePermission('admin.faculties.delete'), withId(), ac.deleteFaculty);

/* Departments */
router.get('/departments', requirePermission('admin.departments.view', 'dept.dashboard.view'), ac.listDepartments);
router.post('/departments', requirePermission('admin.departments.create'), validate(...departmentRules), ac.createDepartment);
router.patch('/departments/:id', requirePermission('admin.departments.edit'), withId(...departmentRules), ac.updateDepartment);
router.delete('/departments/:id', requirePermission('admin.departments.delete'), withId(), ac.deleteDepartment);

/* Programs */
router.get('/programs', requirePermission('admin.programs.view', 'dept.courses.view'), ac.listPrograms);
router.post('/programs', requirePermission('admin.programs.create'), validate(...programRules), ac.createProgram);
router.patch('/programs/:id', requirePermission('admin.programs.edit'), withId(...programRules), ac.updateProgram);
router.delete('/programs/:id', requirePermission('admin.programs.delete'), withId(), ac.deleteProgram);

/* Catalog courses */
router.get('/courses', requirePermission('admin.courses.view', 'admin.syllabus.view', 'admin.syllabus.manage', 'dept.courses.view', 'dept.syllabus.view'), ac.listCatalogCourses);
router.get('/courses/:id', requirePermission('admin.courses.view', 'dept.courses.view'), withId(), scopeParam('course'), ac.getCatalogCourse);
// Course syllabus (chapters -> topics); topic ids are kept on save so teachers' progress stays attached.
const syl = require('../controllers/syllabusController');
router.get('/courses/:id/syllabus', requirePermission('admin.courses.view', 'admin.syllabus.view', 'admin.syllabus.manage', 'dept.courses.view', 'dept.syllabus.view'), withId(), scopeParam('course'), syl.getCourseSyllabus);
router.put('/courses/:id/syllabus', requirePermission('admin.syllabus.manage', 'admin.courses.edit', 'dept.courses.manage'), withId(
  body('chapters').optional().isArray({ max: 60 }).withMessage('must be a list of chapters'), str('chapters.*.title', 200), body('chapters.*._id').optional({ values: 'falsy' }).isMongoId(),
  body('chapters.*.topics').optional().isArray({ max: 80 }), str('chapters.*.topics.*.title', 300), body('chapters.*.topics.*._id').optional({ values: 'falsy' }).isMongoId(),
  body('chapters.*.topics.*.week').optional({ values: 'null' }).isInt({ min: 1, max: 30 }).withMessage('must be a week 1-30'),
  str('weeklyPlan', 5000), str('practicalWork', 3000), str('description', 4000), str('objectives', 4000), ...strs('learningOutcomes', 500, 50), str('recommendedBooks', 4000), str('assessmentCriteria', 4000), str('referenceMaterials', 4000),
), scopeParam('course'), syl.saveCourseSyllabus);
router.post('/courses', requirePermission('admin.courses.create', 'dept.courses.manage'), validate(...courseRules), ac.createCatalogCourse);
router.patch('/courses/:id', requirePermission('admin.courses.edit', 'dept.courses.manage'), withId(...courseRules), scopeParam('course'), ac.updateCatalogCourse);
router.post('/courses/:id/archive', requirePermission('admin.courses.edit'), withId(), scopeParam('course'), ac.archiveCatalogCourse);
router.post('/courses/:id/duplicate', requirePermission('admin.courses.create'), withId(), scopeParam('course'), ac.duplicateCatalogCourse);
router.delete('/courses/:id', requirePermission('admin.courses.delete'), withId(), ac.deleteCatalogCourse);

/* Admission batches and roll numbers */
router.get('/batches', requirePermission('admin.batches.view'), validate(id('programId'), id('sessionId'), id('facultyId')), bc.listBatches);
router.get('/batches/:id/students', requirePermission('admin.batches.view'), withId(), bc.batchStudents);
router.get('/roll-numbers/find', requirePermission('admin.batches.view'), bc.findByRoll);
// Super Admin only (checked in the controller as well): a roll number is permanent, so a correction needs a reason and is logged.
router.post('/students/:id/roll-number', requirePermission('admin.batches.manage'), withId(str('rollNumber', 30), str('reason', 300)), bc.correctRoll);

/* Sessions */
router.get('/sessions', requirePermission('admin.sessions.view'), ac.listSessions);
router.post('/sessions/generate', requirePermission('admin.sessions.create'), validate(num('count', 1, 6)), ac.generateTerms);
router.post('/sessions/:id/status', requirePermission('admin.sessions.edit'), withId(oneOf('action', ['activate', 'deactivate', 'cancel', 'postpone', 'open-admissions', 'close-admissions']), num('days', -366, 366)), ac.sessionAction);
router.post('/sessions', requirePermission('admin.sessions.create'), validate(...sessionRules), ac.createSession);
router.patch('/sessions/:id', requirePermission('admin.sessions.edit'), withId(...sessionRules), ac.updateSession);
router.delete('/sessions/:id', requirePermission('admin.sessions.delete'), withId(), ac.deleteSession);
// End a session now: its students move to the next semester of the next session (also runs by itself after the end date).
router.get('/sessions/:id/rollover', requirePermission('admin.sessions.edit'), withId(), ac.rolloverPreview);
router.post('/sessions/:id/rollover', requirePermission('admin.sessions.edit'), withId(), ac.rolloverNow);

/* Semesters */
router.get('/semesters', requirePermission('admin.semesters.view', 'admin.sessions.view'), ac.listSemesters);
router.post('/semesters', requirePermission('admin.semesters.create'), validate(...semesterRules), ac.createSemester);
router.patch('/semesters/:id', requirePermission('admin.semesters.edit'), withId(...semesterRules), ac.updateSemester);
router.delete('/semesters/:id', requirePermission('admin.semesters.delete'), withId(), ac.deleteSemester);

/* Sections */
// Curriculum: semester-wise courses of a degree program
const cur = require('../controllers/curriculumController');
const CURRICULUM_TYPES = ['Core', 'Elective', 'General Education', 'University Required'];
router.get('/curriculum', requirePermission('admin.programs.view', 'admin.courses.view', 'admin.syllabus.view', 'admin.syllabus.manage', 'dept.courses.view', 'dept.syllabus.view'), validate(query('programId').isMongoId().withMessage('must be a valid id')), cur.list);
router.post('/curriculum', requirePermission('admin.programs.edit'), validate(
  body('programId').isMongoId().withMessage('must be a valid id'), body('catalogCourseId').isMongoId().withMessage('must be a valid id'),
  body('semesterNumber').isInt({ min: 1, max: 20 }).withMessage('must be 1–20').toInt(), body('courseType').optional().isIn(CURRICULUM_TYPES).withMessage('is not a valid course type'),
), cur.add);
router.patch('/curriculum/:id', requirePermission('admin.programs.edit'), withId(
  body('semesterNumber').optional().isInt({ min: 1, max: 20 }).withMessage('must be 1–20').toInt(), body('courseType').optional().isIn(CURRICULUM_TYPES).withMessage('is not a valid course type'),
  body('status').optional().isIn(['Active', 'Inactive']).withMessage('must be Active or Inactive'),
), cur.update);
router.delete('/curriculum/:id', requirePermission('admin.programs.edit'), withId(), cur.remove);
router.post('/curriculum/offer', requirePermission('admin.offerings.create'), validate(body('sectionId').isMongoId().withMessage('must be a valid id'), body('semesterId').optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id')), cur.offerSemester);

router.get('/sections', requirePermission('admin.sections.view'), ac.listSections);
router.post('/sections', requirePermission('admin.sections.create'), validate(...sectionRules), ac.createSection);
router.patch('/sections/:id', requirePermission('admin.sections.edit'), withId(...sectionRules), ac.updateSection);
router.delete('/sections/:id', requirePermission('admin.sections.delete'), withId(), ac.deleteSection);
// One section per program semester by default; the office divides a section in two, or joins two back into one.
router.get('/sections/:id/split', requirePermission('admin.sections.view'), withId(oneOf('order', ['roll', 'name'], { optional: true, location: query })), scopeParam('section'), ac.sectionSplitPreview);
router.post('/sections/:id/split', requirePermission('admin.sections.create'), requirePermission('admin.sections.edit'),
  withId(intIn('moveCount', 1, 1000, { optional: true }), oneOf('order', ['roll', 'name'], { optional: true }), bool('keepTeachers'), str('keepName', 60), str('newName', 60)), ac.splitSection);
router.post('/sections/:id/join', requirePermission('admin.sections.edit'), requirePermission('admin.sections.delete'),
  withId(body('intoSectionId').isMongoId().withMessage('must be a valid id'), str('name', 60)), ac.joinSection);

/* Offerings */
router.get('/offerings', requirePermission('admin.offerings.view', 'dept.offerings.view'), ac.listOfferings);
router.post('/offerings', requirePermission('admin.offerings.create'), validate(...offeringRules), ac.createOffering);
router.patch('/offerings/:id', requirePermission('admin.offerings.edit'), withId(...offeringRules), ac.updateOffering);
router.delete('/offerings/:id', requirePermission('admin.offerings.delete'), withId(), ac.deleteOffering);

/* Allocation */
router.get('/allocations', requirePermission('admin.allocation.view', 'dept.allocation.review'), ac.listAllocations);
router.post('/allocations', requirePermission('admin.allocation.manage'), validate(...allocationRules), ac.createAllocation);
router.delete('/allocations/:id', requirePermission('admin.allocation.manage'), withId(), scopeParam('allocation'), ac.deleteAllocation);

/* Enrollment */
router.get('/enrollments', requirePermission('admin.enrollment.view'), ac.listEnrollments);
router.post('/enrollments', requirePermission('admin.enrollment.manage'), validate(...enrollmentRules), ac.createEnrollment);
router.patch('/enrollments/:id/drop', requirePermission('admin.enrollment.manage'), withId(), ac.dropEnrollment);

/* Reports */
router.get('/reports/attendance-shortage', requirePermission('dept.attendance.view', 'admin.reports.view', 'admin.attendance.view'), validate(
  query('semesterId').optional().isMongoId().withMessage('must be a valid id'),
  query('offeringId').optional().isMongoId().withMessage('must be a valid id'),
), require('../controllers/attendanceController').shortageReport);

/* Users (only the Super Admin can create or change admin accounts — enforced in the controller) */
router.get('/users', requirePermission('admin.users.view', 'admin.teachers.view', 'admin.students.view'), um.listUsers);
router.get('/users/suggest-email', requirePermission('admin.users.create', 'admin.teachers.manage'), validate(
  oneOf('role', ['Teacher', 'Student'], { location: query }), query('firstName').optional().isString().isLength({ max: 60 }),
  query('middleName').optional().isString().isLength({ max: 60 }), query('lastName').optional().isString().isLength({ max: 60 }),
), um.suggestEmail);
router.post('/users', requirePermission('admin.users.create'), validate(...userRules(true)), um.createUser);
router.patch('/users/:id', requirePermission('admin.users.edit'), withId(...userRules(false)), um.updateUser);
router.patch('/users/:id/status', requirePermission('admin.users.status', 'admin.users.edit'), withId(
  oneOf('status', USER_STATUS),
  str('reason', 300),
), um.setUserStatus);
router.post('/users/:id/reset-password', requirePermission('admin.users.edit', 'it.accounts.reset'), withId(
  body('password').optional({ values: 'falsy' }).isString().withMessage('must be text').bail()
    .isLength({ max: 128 }).withMessage('must be at most 128 characters'), // policy checked in the controller
), um.resetPassword);

module.exports = router;
