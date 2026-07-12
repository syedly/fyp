const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { openAttendance, checkIn, getAttendanceRecords } = require('../controllers/attendanceController');

router.post('/:courseId/attendance/open', requireAuth, requireRole('Teacher'), openAttendance);
router.get('/:courseId/attendance', requireAuth, requireRole('Teacher'), getAttendanceRecords);
router.post('/:id/checkin', requireAuth, requireRole('Student'), checkIn);

module.exports = router;
