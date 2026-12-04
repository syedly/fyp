const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { validate, idParam, text } = require('../middleware/validate');
const { createCourse, getCourses, getCatalog, getCourse, updateCourse, deleteCourse, enrollCourse, getRoster } = require('../controllers/courseController');
const { listCourseQuizzes } = require('../controllers/quizController');

const courseFields = (optional) => [
  text('title', { max: 200, optional }),
  text('description', { min: 0, max: 5000, optional: true }),
];

router.post('/', requireAuth, requireRole('Teacher'), validate(courseFields(false)), createCourse);
router.get('/', requireAuth, getCourses);
router.get('/catalog', requireAuth, requireRole('Student'), getCatalog);
router.get('/:id', requireAuth, validate(idParam()), getCourse);
router.patch('/:id', requireAuth, requireRole('Teacher'), validate(idParam(), courseFields(true)), updateCourse);
router.delete('/:id', requireAuth, requireRole('Teacher'), validate(idParam()), deleteCourse);
router.post('/:id/enroll', requireAuth, requireRole('Student'), validate(idParam()), enrollCourse);
router.get('/:id/roster', requireAuth, requireRole('Teacher'), validate(idParam()), getRoster);
router.get('/:courseId/quizzes', requireAuth, validate(idParam('courseId')), listCourseQuizzes); // owner or enrolled (controller)

module.exports = router;
