const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { validate, body, idParam, oneOf } = require('../middleware/validate');
const { plainQuery, str, id } = require('../middleware/fieldRules');
const {
  getTeacherProfile,
  getDashboardExtras,
  listTimetable,
  createTimetableSlot,
  deleteTimetableSlot,
  listLeaves,
  createLeave,
  updateLeaveStatus,
} = require('../controllers/teacherToolsController');

router.use(requireAuth, requireRole('Teacher'), plainQuery);

const required = (field, max) => body(field).isString().withMessage('is required').bail().trim()
  .isLength({ min: 1, max }).withMessage(`must be 1–${max} characters`);

router.get('/me', getTeacherProfile);
router.get('/dashboard-extras', getDashboardExtras);

router.get('/timetable', listTimetable);
router.post('/timetable', validate(
  id('courseId'),
  str('title', 200),
  required('time', 32),
  str('room', 80),
  body('day').exists().withMessage('is required').bail().isInt({ min: 0, max: 6 }).withMessage('must be 0 (Sun) to 6 (Sat)'),
), createTimetableSlot);
router.delete('/timetable/:id', validate(idParam('id')), deleteTimetableSlot);

router.get('/leaves', listLeaves);
router.post('/leaves', validate(
  required('studentName', 120),
  str('courseTitle', 200),
  required('reason', 500),
  required('from', 40),
  required('to', 40),
), createLeave);
router.patch('/leaves/:id', validate(idParam('id'), oneOf('status', ['pending', 'approved', 'rejected'])), updateLeaveStatus);

module.exports = router;
