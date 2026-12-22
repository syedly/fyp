/** Improvement exam requests. Mounted at /api/improvements. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { validate, body, query, idParam } = require('../middleware/validate');
const { plainQuery, str } = require('../middleware/fieldRules');
const c = require('../controllers/improvementController');

router.use(requireAuth, plainQuery);
const withId = (...chains) => validate(idParam('id'), ...chains);
const num = (f, min, max) => body(f).optional({ values: 'falsy' }).isFloat({ min, max }).withMessage(`must be a number from ${min} to ${max}`);

// Student: only their own data (the user id comes from the token).
router.get('/eligible', requireRole('Student'), c.eligible);
router.get('/mine', requireRole('Student'), c.mine);
router.post('/', requireRole('Student'), validate(body('resultId').isMongoId().withMessage('choose a subject')), c.submit);
router.post('/:id/cancel', requireRole('Student'), withId(), c.cancelMine);

// Examination office.
router.get('/', requireRole('Admin'), requirePermission('exam.improvement.view', 'exam.improvement.manage'),
  validate(query('status').optional({ values: 'falsy' }).isIn(['Pending', 'Approved', 'Rejected', 'Completed', 'Cancelled']), query('sessionId').optional({ values: 'falsy' }).isMongoId()), c.list);
router.post('/:id/approve', requireRole('Admin'), requirePermission('exam.improvement.manage'), withId(), c.approve);
router.post('/:id/reject', requireRole('Admin'), requirePermission('exam.improvement.manage'), withId(str('reason', 300)), c.reject);
router.post('/:id/result', requireRole('Admin'), requirePermission('exam.improvement.manage'), withId(num('marks', 0, 10000), num('totalMarks', 1, 10000), num('percentage', 0, 100)), c.recordResult);

module.exports = router;
