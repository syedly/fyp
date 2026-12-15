const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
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

router.use(requireAuth, requireRole('Teacher'));

router.get('/me', getTeacherProfile);
router.get('/dashboard-extras', getDashboardExtras);

router.get('/timetable', listTimetable);
router.post('/timetable', createTimetableSlot);
router.delete('/timetable/:id', deleteTimetableSlot);

router.get('/leaves', listLeaves);
router.post('/leaves', createLeave);
router.patch('/leaves/:id', updateLeaveStatus);

module.exports = router;
