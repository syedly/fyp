/** Official class attendance (spec v2 Phase 10). Mounted at /api/class-attendance. Roles here; ownership and scope in the controller. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { validate, body, query, idParam, oneOf, text } = require('../middleware/validate');
const { plainQuery } = require('../middleware/fieldRules');
const { ATTENDANCE_STATUSES } = require('../models/ClassAttendance');
const c = require('../controllers/classAttendanceController');

const qDate = (f) => query(f).optional({ values: 'falsy' }).isISO8601().withMessage('must be a date');
const qId = (f) => query(f).optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id');

router.use(requireAuth, plainQuery);

// Teacher
router.get('/classes', requireRole('Teacher'), validate(qDate('date')), c.myClasses);
router.put('/sheet', requireRole('Teacher'), validate(
  body('offeringId').isMongoId().withMessage('must be a valid id'),
  body('date').isISO8601().withMessage('must be a date'),
  body('records').isArray({ max: 500 }).withMessage('must be a list of at most 500 students'),
  body('records.*.studentId').isMongoId().withMessage('must be a valid id'),
  body('records.*.status').isIn(ATTENDANCE_STATUSES).withMessage(`must be one of: ${ATTENDANCE_STATUSES.join(', ')}`),
  body('submit').optional().isBoolean({ strict: true }).withMessage('must be true or false'),
), c.saveSheet);

// Teacher (own) or office (by permission / department)
router.get('/sheet', requireRole('Teacher', 'Admin'), validate(
  query('offeringId').isMongoId().withMessage('must be a valid id'), qDate('date'),
), c.getSheet);
router.get('/offerings/:id/summary', requireRole('Teacher', 'Admin'), validate(idParam(), oneOf('format', ['csv', 'xlsx'], { optional: true, location: query })), c.offeringSummary);

// Super Admin override (checked in the controller)
router.patch('/override', requireRole('Admin'), validate(
  oneOf('kind', ['regular', 'makeup'], { optional: true }),
  body('offeringId').if(body('kind').not().equals('makeup')).isMongoId().withMessage('must be a valid id'),
  body('date').if(body('kind').not().equals('makeup')).isISO8601().withMessage('must be a date'),
  body('sessionId').if(body('kind').equals('makeup')).isMongoId().withMessage('must be a valid id'),
  body('studentId').isMongoId().withMessage('must be a valid id'),
  oneOf('status', ATTENDANCE_STATUSES),
  text('reason', { min: 3, max: 500 }),
), c.override);

// Student
router.get('/my', requireRole('Student'), validate(qId('semesterId')), c.myAttendance);

// Office reports
router.get('/report/options', requireRole('Admin'), c.reportOptions);
router.get('/report', requireRole('Admin'), validate(
  oneOf('view', ['daily', 'subject', 'monthly', 'semester', 'teachers'], { optional: true, location: query }),
  qDate('date'), qDate('from'), qDate('to'),
  query('month').optional({ values: 'falsy' }).matches(/^\d{4}-\d{2}$/).withMessage('must be YYYY-MM'),
  qId('semesterId'), qId('departmentId'), qId('programId'), qId('sectionId'), qId('offeringId'), qId('teacherId'),
  oneOf('format', ['csv', 'xlsx'], { optional: true, location: query }),
), c.report);

module.exports = router;
