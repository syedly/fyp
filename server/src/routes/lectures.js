const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { createLecture, getLectures, updateLecture, deleteLecture } = require('../controllers/lectureController');

router.post('/:courseId/lectures', requireAuth, requireRole('Teacher'), createLecture);
router.get('/:courseId/lectures', requireAuth, getLectures);
router.patch('/:id', requireAuth, requireRole('Teacher'), updateLecture);
router.delete('/:id', requireAuth, requireRole('Teacher'), deleteLecture);

module.exports = router;
