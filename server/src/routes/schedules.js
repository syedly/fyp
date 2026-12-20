const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const { validate, body, param } = require('../middleware/validate');
const controller = require('../controllers/scheduleController');
const { isValidCron, isValidTimezone } = require('../services/scheduleRunner');

const createRules = [
  body('title').isString().withMessage('must be text').bail().trim()
    .isLength({ min: 1, max: 160 }).withMessage('must be 1–160 characters'),
  body('prompt').isString().withMessage('must be text').bail().trim()
    .isLength({ min: 1, max: 4000 }).withMessage('must be 1–4000 characters'),
  body('cronExpression').isString().withMessage('must be text').bail().trim()
    .isLength({ min: 9, max: 100 }).withMessage('must be 9–100 characters')
    .custom(isValidCron).withMessage('must be a valid cron expression'),
  body('timezone').optional().isString().withMessage('must be text').bail().trim()
    .isLength({ min: 1, max: 100 }).withMessage('must be 1–100 characters')
    .custom(isValidTimezone).withMessage('must be a valid IANA timezone'),
  body('createdBy').optional().isIn(['ui', 'ai_tool']).withMessage('must be ui or ai_tool'),
];

const updateRules = [
  body('title').optional().isString().withMessage('must be text').bail().trim()
    .isLength({ min: 1, max: 160 }).withMessage('must be 1–160 characters'),
  body('prompt').optional().isString().withMessage('must be text').bail().trim()
    .isLength({ min: 1, max: 4000 }).withMessage('must be 1–4000 characters'),
  body('cronExpression').optional().isString().withMessage('must be text').bail().trim()
    .isLength({ min: 9, max: 100 }).withMessage('must be 9–100 characters')
    .custom(isValidCron).withMessage('must be a valid cron expression'),
  body('timezone').optional().isString().withMessage('must be text').bail().trim()
    .isLength({ min: 1, max: 100 }).withMessage('must be 1–100 characters')
    .custom(isValidTimezone).withMessage('must be a valid IANA timezone'),
  body('status').optional().isIn(['active', 'paused']).withMessage('must be active or paused'),
];

router.use(requireAuth);
router.get('/', controller.listSchedules);
router.post('/', validate(createRules), controller.createSchedule);
router.patch('/:id', validate(param('id').isMongoId(), updateRules), controller.updateSchedule);
router.delete('/:id', validate(param('id').isMongoId()), controller.deleteSchedule);
router.post('/:id/run', validate(param('id').isMongoId()), controller.runScheduleNow);
router.get('/:id/runs', validate(param('id').isMongoId()), controller.listScheduleRuns);

module.exports = router;
