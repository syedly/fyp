/**
 * Student records and class reports (spec v2 Phase 14). Mounted at /api/records.
 * Office: admin.students.view / admin.students.manage (Department Coordinators see their own department's
 * students). Students: their own record. Teachers: reports for the classes they teach.
 */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { plainQuery } = require('../middleware/fieldRules');
const { validate, body, query, idParam, text, oneOf } = require('../middleware/validate');
const { TYPES } = require('../models/StudentRecordEvent');
const r = require('../controllers/recordsController');

router.use(requireAuth, plainQuery);

const recordFormat = oneOf('format', ['json', 'pdf'], { optional: true, location: query });
const ids = [
  body('studentIds').isArray({ min: 1, max: 500 }).withMessage('choose 1–500 students'),
  body('studentIds.*').isMongoId().withMessage('must be a valid id'),
  text('remarks', { min: 0, max: 500, optional: true }),
];

/* Student */
router.get('/me', requireRole('Student'), validate(recordFormat), r.myRecord);

/* Teacher: class performance reports */
router.get('/classes', requireRole('Teacher'), r.myClasses);
router.get('/classes/:id', requireRole('Teacher'), validate(idParam(), oneOf('format', ['json', 'csv', 'xlsx', 'pdf'], { optional: true, location: query })), r.classReport);

/* Office */
router.get('/', requirePermission('admin.students.view', 'admin.students.manage'), validate(
  oneOf('type', TYPES, { optional: true, location: query }), oneOf('format', ['json', 'csv', 'xlsx', 'pdf'], { optional: true, location: query }),
  query('programId').optional({ values: 'falsy' }).isMongoId(), query('from').optional({ values: 'falsy' }).isISO8601(), query('to').optional({ values: 'falsy' }).isISO8601(),
  query('page').optional().isInt({ min: 1, max: 10000 }), query('limit').optional().isInt({ min: 1, max: 100 }),
), r.register);
router.get('/candidates', requirePermission('admin.students.manage'), validate(
  query('programId').optional({ values: 'falsy' }).isMongoId(), query('sectionId').optional({ values: 'falsy' }).isMongoId(), query('semester').optional({ values: 'falsy' }).isInt({ min: 1, max: 20 }),
), r.candidates);
router.post('/promote', requirePermission('admin.students.manage'), validate(...ids, body('toSectionId').optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id')), r.promote);
router.post('/graduate', requirePermission('admin.students.manage'), validate(...ids), r.graduate);
router.get('/students/:id', requirePermission('admin.students.view', 'admin.students.manage', 'dept.students.view'), validate(idParam(), recordFormat), r.studentRecordFor);
router.post('/students/:id/standing', requirePermission('admin.students.manage'), validate(idParam(), oneOf('academicStatus', ['Active', 'Withdrawn', 'Suspended']), text('remarks', { min: 3, max: 500 })), r.setStanding);

module.exports = router;
