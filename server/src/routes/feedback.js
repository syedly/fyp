/** Course feedback. Mounted at /api/feedback. Roles here; ownership and scope in the controller. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { validate, body, query } = require('../middleware/validate');
const { plainQuery } = require('../middleware/fieldRules');
const { FEEDBACK_QUESTIONS } = require('../models/CourseFeedback');
const c = require('../controllers/feedbackController');

const qId = (f) => query(f).optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id');

router.use(requireAuth, plainQuery);

router.get('/me', requireRole('Student'), c.myFeedback);
router.post('/', requireRole('Student'), validate(
  body('offeringId').isMongoId().withMessage('must be a valid id'),
  body('ratings').isObject().withMessage('must be an object of ratings'),
  ...FEEDBACK_QUESTIONS.map((q) => body(`ratings.${q.key}`).isInt({ min: 1, max: 5 }).withMessage('must be a whole number 1–5')),
  body('comment').optional().isString().withMessage('must be text').isLength({ max: 1000 }).withMessage('must be at most 1000 characters'),
), c.submitFeedback);

router.get('/teacher', requireRole('Teacher'), c.teacherFeedback);

router.get('/admin', requireRole('Admin'), validate(
  qId('facultyId'), qId('departmentId'), qId('programId'), qId('semesterId'),
  query('q').optional().isString().isLength({ max: 100 }).withMessage('must be at most 100 characters'),
  query('sort').optional().isIn(['high', 'low']).withMessage('must be high or low'),
  query('page').optional().isInt({ min: 1, max: 10000 }).withMessage('must be a page number'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('must be 1–100'),
), c.adminFeedback);
router.patch('/settings', requireRole('Admin'), requirePermission('admin.settings.edit'), validate(
  body('open').optional().isBoolean({ strict: true }).withMessage('must be true or false'),
  body('minResponses').optional().isInt({ min: 1, max: 50 }).withMessage('must be 1–50').toInt(),
), c.updateFeedbackSettings);

module.exports = router;
