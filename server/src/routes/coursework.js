/**
 * Coursework inside an LMS course: assignments, submissions and course announcements. Mounted at /api.
 * Roles are checked here; ownership (course owner / enrolled student / own submission) in the controllers.
 * File fields come as multipart/form-data, so multer runs before the body rules.
 */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { validate, body, query, idParam, text, intIn } = require('../middleware/validate');
const { aiLimiter } = require('../middleware/rateLimiter');
const { uploadOne } = require('../services/fileStorage');
const a = require('../controllers/assignmentController');
const ann = require('../controllers/announcementController');

const teacher = [requireAuth, requireRole('Teacher')];
const student = [requireAuth, requireRole('Student')];
const member = [requireAuth, requireRole('Teacher', 'Student')];

const flag = (field) => body(field).optional({ values: 'falsy' }).isBoolean().withMessage('must be true or false').toBoolean();
const assignmentRules = (optional) => [
  text('title', { max: 200, optional }),
  text('description', { min: 0, max: 10000, optional: true }),
  (optional ? body('dueAt').optional() : body('dueAt').exists().withMessage('is required'))
    .isISO8601().withMessage('must be a date and time').toDate(),
  intIn('totalMarks', 1, 1000, { optional }),
  flag('allowLate'),
];

/* Assignments */
router.post('/courses/:courseId/assignments', ...teacher, validate(idParam('courseId')), uploadOne('file'), validate(assignmentRules(false)), a.createAssignment);
router.get('/courses/:courseId/assignments', ...member, validate(idParam('courseId')), a.listAssignments);
router.get('/assignments/mine', ...student, a.myAssignments);
router.get('/assignments/pending-grading', ...teacher, a.pendingGrading);
router.get('/assignments/:id', ...member, validate(idParam()), a.getAssignment);
router.patch('/assignments/:id', ...teacher, validate(idParam()), uploadOne('file'), validate(assignmentRules(true)), a.updateAssignment);
router.delete('/assignments/:id', ...teacher, validate(idParam()), a.deleteAssignment);
router.get('/assignments/:id/attachment', ...member, validate(idParam()), a.downloadAttachment);

/* Submissions */
router.post('/assignments/:id/submit', ...student, validate(idParam()), uploadOne('file'), validate(text('text', { min: 0, max: 20000, optional: true })), a.submitAssignment);
router.get('/assignments/:id/submissions', ...teacher, validate(idParam()), a.listSubmissions);
router.patch('/submissions/:id/grade', ...teacher, validate(
  idParam(),
  body('marks').exists().withMessage('is required').isFloat({ min: 0, max: 1000 }).withMessage('must be a number from 0').toFloat(),
  text('feedback', { min: 0, max: 5000, optional: true }),
), a.gradeSubmission);
router.post('/submissions/:id/review', ...teacher, aiLimiter, validate(idParam()), a.reviewSubmission);
router.get('/submissions/:id/file', ...member, validate(idParam()), a.downloadSubmission);

/* Course announcements */
const announcementRules = (optional) => [
  text('title', { max: 200, optional }), text('body', { max: 10000, optional }),
  body('pinned').optional().isBoolean({ strict: true }).withMessage('must be true or false'),
];
router.post('/courses/:courseId/announcements', ...teacher, validate(idParam('courseId'), announcementRules(false)), ann.createCourseAnnouncement);
router.get('/courses/:courseId/announcements', ...member, validate(idParam('courseId')), ann.listCourseAnnouncements);
router.get('/announcements/course-feed', ...member, validate(query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('must be 1–100')), ann.myCourseAnnouncements);
router.patch('/announcements/course/:id', ...teacher, validate(idParam(), announcementRules(true)), ann.updateCourseAnnouncement);
router.delete('/announcements/course/:id', ...teacher, validate(idParam()), ann.deleteCourseAnnouncement);

module.exports = router;
