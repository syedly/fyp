/** GPA planner (what-if) for students. Mounted at /api/gpa. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { validate, body } = require('../middleware/validate');
const { plainQuery } = require('../middleware/fieldRules');
const c = require('../controllers/gpaController');

router.use(requireAuth, requireRole('Student'), plainQuery);

router.get('/planner', c.planner);
router.post('/what-if', validate(
  body('grades').isArray({ max: 30 }).withMessage('must be a list of at most 30 courses'),
  body('grades.*.offeringId').isMongoId().withMessage('must be a valid id'),
  body('grades.*.grade').isString().isLength({ min: 1, max: 3 }).withMessage('must be a grade such as A or B+'),
  body('targetCgpa').optional({ values: 'null' }).isFloat({ min: 0, max: 4 }).withMessage('must be between 0 and 4').toFloat(),
), c.calculate);

module.exports = router;
