const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { createCourse, getCourses, getCourse, updateCourse, deleteCourse, enrollCourse, getRoster } = require('../controllers/courseController');

router.post('/', requireAuth, requireRole('Teacher'), createCourse);
router.get('/', requireAuth, getCourses);
router.get('/:id', requireAuth, getCourse);
router.patch('/:id', requireAuth, requireRole('Teacher'), updateCourse);
router.delete('/:id', requireAuth, requireRole('Teacher'), deleteCourse);
router.post('/:id/enroll', requireAuth, requireRole('Student'), enrollCourse);
router.get('/:id/roster', requireAuth, requireRole('Teacher'), getRoster);

module.exports = router;
