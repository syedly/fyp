const express = require('express');
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission, requireActiveAdmin } = require('../middleware/requirePermission');
const { validate, body, idParam, oneOf } = require('../middleware/validate');
const { plainQuery, str, num, status } = require('../middleware/fieldRules');
const {
  getAdminStats,
  getDashboardExtras,
  listFaculty,
  getFaculty,
  createFaculty,
  updateFaculty,
  updateFacultyAcademics,
  listSpecialties,
  addSpecialty,
  deleteFaculty,
  listTeachers,
  listStudents,
  listAgenda,
  createAgenda,
  deleteAgenda,
} = require('../controllers/adminController');

const { getHubStats } = require('../controllers/hubStatsController');

const router = express.Router();

router.use(requireAuth, requireRole('Admin'), plainQuery);

const withId = (...chains) => validate(idParam('id'), ...chains);
const obj = (field) => body(field).optional({ values: 'null' }).isObject().withMessage('must be an object');

// Faculty member profile (nested form). Sub-objects must be objects; the fields used for login and names must be text.
const facultyRules = [
  obj('personal'), obj('professional'), obj('academic'), obj('research'),
  body('qualifications').optional({ values: 'null' }).isArray({ max: 20 }).withMessage('must be a list'),
  body('qualifications.*').optional().isObject().withMessage('must be an object'),
  body('academic.courses').optional({ values: 'null' }).isArray({ max: 50 }).withMessage('must be a list'),
  ...['firstName', 'middleName', 'lastName', 'officialEmail', 'personalEmail', 'mobile', 'cnic'].map((f) => str(`personal.${f}`, 200)),
  ...['faculty', 'department', 'designation', 'empType', 'office'].map((f) => str(`professional.${f}`, 200)),
  body('personal.officialEmail').optional({ values: 'falsy' }).isEmail().withMessage('must be a valid email'),
  body('salary').optional({ values: 'null' }).isObject().withMessage('must be an object'),
  oneOf('salary.basis', ['Monthly', 'PerLecture'], { optional: true }), num('salary.amount', 0, 10000000),
  str('photo', 900000), // data URL from the form; the 1 MB JSON limit applies anyway
  str('facultyId', 40), str('employeeId', 40),
  body(['departmentId', 'programId']).optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id'),
  status(['Active', 'On Leave', 'Inactive']),
  ...academicRules(),
];

// Official academic part of a teacher profile: faculty → departments associations, specialties, workload limit.
function academicRules() {
  return [
    body('facultyDepartmentAssignments').optional().isArray({ max: 20 }).withMessage('must be a list of at most 20 faculties'),
    body('facultyDepartmentAssignments.*').isObject().withMessage('must be an object'),
    body('facultyDepartmentAssignments.*.facultyId').isMongoId().withMessage('must be a valid id'),
    body('facultyDepartmentAssignments.*.departmentIds').isArray({ min: 1, max: 30 }).withMessage('must list at least one department'),
    body('facultyDepartmentAssignments.*.departmentIds.*').isMongoId().withMessage('must be a valid id'),
    body('specialties').optional().isArray({ max: 40 }).withMessage('must be a list of at most 40 specialties'),
    body('specialties.*').isString().withMessage('must be text').bail().trim().isLength({ min: 1, max: 60 }).withMessage('must be 1–60 characters'),
    body('maxCreditHours').optional({ values: 'null' }).isInt({ min: 1, max: 60 }).withMessage('must be a whole number from 1 to 60').toInt(),
  ];
}

const agendaRules = [
  body('title').isString().withMessage('is required').bail().trim().isLength({ min: 1, max: 200 }).withMessage('must be 1–200 characters'),
  body('time').isString().withMessage('is required').bail().trim().isLength({ min: 1, max: 32 }).withMessage('must be 1–32 characters'),
  str('meta', 120),
  num('day', 0, 6),
  oneOf('accent', ['teal', 'blue', 'amber', 'navy'], { optional: true }),
];

// University-wide dashboard numbers (Phase 7 adds office-specific widgets for Sub Admins).
router.get('/stats', requirePermission('admin.reports.view', 'dept.dashboard.view'), getAdminStats);
router.get('/dashboard-extras', requireActiveAdmin, getDashboardExtras);
router.get('/hub-stats', requireActiveAdmin, getHubStats);

// Faculty member profiles (teachers): Academic office (teachers.*) and HR (staff.*).
router.get('/faculty', requirePermission('admin.teachers.view', 'hr.staff.view'), listFaculty);
router.get('/faculty/:id', requirePermission('admin.teachers.view', 'hr.staff.view'), withId(), getFaculty);
router.post('/faculty', requirePermission('admin.teachers.manage', 'hr.staff.manage'), validate(...facultyRules), createFaculty);
router.patch('/faculty/:id', requirePermission('admin.teachers.manage', 'hr.staff.manage'), withId(...facultyRules), updateFaculty);
router.delete('/faculty/:id', requirePermission('admin.teachers.manage', 'hr.staff.manage'), withId(), deleteFaculty);
router.patch('/faculty/:id/academics', requirePermission('admin.teachers.manage', 'admin.teachers.academics'), withId(...academicRules()), updateFacultyAcademics);

// Teacher specialties offered in the forms; adding to the shared list needs its own right.
router.get('/specialties', requirePermission('admin.teachers.view', 'admin.teachers.manage', 'admin.teachers.academics', 'admin.allocation.view', 'hr.staff.view'), listSpecialties);
router.post('/specialties', requirePermission('admin.specialties.manage'), validate(
  body('name').isString().withMessage('is required').bail().trim().isLength({ min: 2, max: 60 }).withMessage('must be 2–60 characters'),
), addSpecialty);

router.get('/teachers', requirePermission('admin.teachers.view', 'hr.staff.view'), listTeachers);
router.get('/students', requirePermission('admin.students.view'), listStudents);

router.get('/agenda', requireActiveAdmin, listAgenda);
router.post('/agenda', requirePermission('admin.settings.edit'), validate(...agendaRules), createAgenda);
router.delete('/agenda/:id', requirePermission('admin.settings.edit'), withId(), deleteAgenda);

module.exports = router;
