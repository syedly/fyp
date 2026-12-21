/** Merged classes (cross-listed / combined course sections). Mounted at /api/merged-classes. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { validate, body, query, idParam, oneOf } = require('../middleware/validate');
const { plainQuery } = require('../middleware/fieldRules');
const c = require('../controllers/mergedClassController');

router.use(requireAuth, plainQuery);

const VIEW = ['admin.merged.view', 'admin.merged.manage'];
const MANAGE = 'admin.merged.manage';
const ATTENDANCE = ['Present', 'Absent', 'Late', 'Approved Leave'];
const idList = (f, { min = 0, max = 20, optional = true } = {}) => [
  (optional ? body(f).optional() : body(f)).isArray({ min, max }).withMessage(`must be a list of ${min}–${max} offerings`),
  body(`${f}.*`).isMongoId().withMessage('must be a valid id'),
];
const reason = (f) => body(f).optional().isString().withMessage('must be text').bail().trim().isLength({ max: 300 }).withMessage('must be at most 300 characters');
const exceptions = [
  body('coTeaching').optional().isObject().withMessage('must be an object'),
  body('coTeaching.approved').optional().isBoolean({ strict: true }).withMessage('must be true or false'),
  reason('coTeaching.reason'),
  body('equivalence').optional().isObject().withMessage('must be an object'),
  body('equivalence.confirmed').optional().isBoolean({ strict: true }).withMessage('must be true or false'),
  reason('equivalence.reason'),
];
const filters = [
  query(['offeringId', 'programId', 'sectionId']).optional().isMongoId().withMessage('must be a valid id'),
  query('q').optional().isString().isLength({ max: 80 }).withMessage('must be at most 80 characters'),
];
const dateQ = query('date').optional().isISO8601().withMessage('must be a date');

router.get('/options', requirePermission(...VIEW), c.options);
router.get('/offerings', requirePermission(...VIEW), validate(
  query('semesterId').isMongoId().withMessage('must be a valid id'),
  query('baseOfferingId').optional().isMongoId().withMessage('must be a valid id'),
  query('q').optional().isString().isLength({ max: 80 }).withMessage('must be at most 80 characters'),
), c.offerings);
router.post('/preview', requirePermission(...VIEW), validate(
  ...idList('offeringIds', { min: 1, optional: false }), body('mergedClassId').optional().isMongoId().withMessage('must be a valid id'), ...exceptions,
), c.preview);
router.get('/', requirePermission(...VIEW), validate(
  query('semesterId').optional().isMongoId().withMessage('must be a valid id'),
  oneOf('status', ['Active', 'Dissolved'], { optional: true, location: query }),
  query('q').optional().isString().isLength({ max: 80 }).withMessage('must be at most 80 characters'),
), c.list);
router.post('/', requirePermission(MANAGE), validate(
  ...idList('offeringIds', { min: 2, optional: false }),
  body('title').optional().isString().withMessage('must be text').bail().trim().isLength({ max: 160 }).withMessage('must be at most 160 characters'),
  ...exceptions,
), c.create);

// Teacher's own combined classes (before /:id).
router.get('/teacher/mine', requireRole('Teacher'), c.mine);

// Office (view) or the class's own teacher; checked in the controller.
router.get('/:id', validate(idParam('id'), ...filters), c.detail);
router.patch('/:id', requirePermission(MANAGE), validate(
  idParam('id'),
  body('title').optional().isString().withMessage('must be text').bail().trim().isLength({ min: 1, max: 160 }).withMessage('must be 1–160 characters'),
  ...idList('addOfferingIds'), ...idList('removeOfferingIds'), ...exceptions,
), c.update);
router.post('/:id/unmerge', requirePermission(MANAGE), validate(
  idParam('id'), body('confirm').isBoolean({ strict: true }).withMessage('must be true or false'), reason('reason'),
), c.unmerge);

router.get('/:id/attendance', validate(idParam('id'), dateQ), c.attendanceSheet);
router.post('/:id/attendance', requireRole('Teacher'), validate(
  idParam('id'),
  body('date').isISO8601().withMessage('must be a date'),
  body('records').isArray({ max: 2000 }).withMessage('must be a list'),
  body('records.*.studentId').isMongoId().withMessage('must be a valid id'),
  body('records.*.offeringId').optional().isMongoId().withMessage('must be a valid id'),
  body('records.*.status').isIn(ATTENDANCE).withMessage(`must be one of ${ATTENDANCE.join(', ')}`),
  body('submit').optional().isBoolean({ strict: true }).withMessage('must be true or false'),
), c.saveAttendance);
router.get('/:id/attendance/report', validate(idParam('id'), ...filters, oneOf('format', ['csv', 'xlsx'], { optional: true, location: query })), c.attendanceReport);

router.get('/:id/exams', validate(idParam('id')), c.exams);
router.get('/:id/exams/sheet', validate(idParam('id'), query('key').isString().isLength({ min: 1, max: 300 }).withMessage('is required')), c.marksSheet);
router.put('/:id/exams/sheet', requireRole('Teacher'), validate(
  idParam('id'),
  body('key').isString().isLength({ min: 1, max: 300 }).withMessage('is required'),
  body('marks').isArray({ max: 2000 }).withMessage('must be a list'),
  body('marks.*.studentId').isMongoId().withMessage('must be a valid id'),
  body('marks.*.offeringId').optional().isMongoId().withMessage('must be a valid id'),
  body('marks.*.marks').optional({ values: 'null' }).isFloat({ min: 0, max: 1000 }).withMessage('must be a number from 0').toFloat(),
  body('marks.*.absent').optional().isBoolean({ strict: true }).withMessage('must be true or false'),
  body('submit').optional().isBoolean({ strict: true }).withMessage('must be true or false'),
), c.saveMarks);

module.exports = router;
