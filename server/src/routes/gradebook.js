const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { getGradebook, getMyGradebook, overrideGrade } = require('../controllers/gradebookController');

router.get('/:courseId/gradebook', requireAuth, requireRole('Teacher'), getGradebook);
router.get('/:courseId/gradebook/me', requireAuth, requireRole('Student'), getMyGradebook);
router.patch('/:id', requireAuth, requireRole('Teacher'), overrideGrade);

module.exports = router;
