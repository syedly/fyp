/** Exam schedules (term-level exam periods). Mounted at /api/exam-schedules. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const { requirePermission } = require('../middleware/requirePermission');
const { validate, body, query, idParam, oneOf } = require('../middleware/validate');
const { plainQuery, str, id } = require('../middleware/fieldRules');
const ExamSchedule = require('../models/ExamSchedule');
const c = require('../controllers/examScheduleController');

const day = (f, req) => (req ? body(f).isISO8601().withMessage('must be a date (YYYY-MM-DD)') : body(f).optional({ values: 'falsy' }).isISO8601().withMessage('must be a date (YYYY-MM-DD)'));
const rules = (creating) => [
  creating ? body('sessionId').isMongoId().withMessage('choose a term') : id('sessionId'),
  creating ? oneOf('type', ExamSchedule.TYPES) : oneOf('type', ExamSchedule.TYPES, { optional: true }),
  creating ? body('title').isString().bail().trim().isLength({ min: 1, max: 150 }).withMessage('must be 1–150 characters') : str('title', 150),
  day('startDate', creating), day('endDate', creating), day('announcementDate', false),
  str('description', 1000), str('instructions', 2000),
  oneOf('shift', ExamSchedule.SHIFTS, { optional: true }),
  body('scope').optional().isObject().withMessage('must be an object'),
  oneOf('scope.level', ExamSchedule.LEVELS, { optional: true }),
  id('scope.facultyId'), id('scope.departmentId'), id('scope.programId'), id('scope.sectionId'),
];

router.use(requireAuth, plainQuery);
const withId = (...chains) => validate(idParam('id'), ...chains);

// Everyone signed in: the schedules that apply to them (staff with exam permissions see all, drafts included).
router.get('/', validate(query('sessionId').optional({ values: 'falsy' }).isMongoId(), query('type').optional({ values: 'falsy' }).isIn(ExamSchedule.TYPES), query('status').optional({ values: 'falsy' }).isIn(ExamSchedule.STATUSES)), c.list);

router.post('/', requirePermission('exam.schedule.manage'), validate(...rules(true)), c.create);
router.patch('/:id', requirePermission('exam.schedule.manage'), withId(...rules(false)), c.update);
router.post('/:id/publish', requirePermission('exam.schedule.manage'), withId(), c.publish);
router.post('/:id/cancel', requirePermission('exam.schedule.manage'), withId(str('reason', 300)), c.cancel);
router.delete('/:id', requirePermission('exam.schedule.manage'), withId(), c.remove);

module.exports = router;
