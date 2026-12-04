const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { validate, body, idParam } = require('../middleware/validate');
const { getGradebook, getMyGradebook, overrideGrade } = require('../controllers/gradebookController');

router.get('/:courseId/gradebook', requireAuth, requireRole('Teacher'), validate(idParam('courseId')), getGradebook);
router.get('/:courseId/gradebook/me', requireAuth, requireRole('Student'), validate(idParam('courseId')), getMyGradebook);
router.patch('/:id', requireAuth, requireRole('Teacher'),
  validate(idParam(), body('score').exists().withMessage('is required').bail().isFloat({ min: 0, max: 100 }).withMessage('must be a number from 0 to 100').toFloat()),
  overrideGrade);

module.exports = router;
