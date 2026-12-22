/** Teacher attendance (Admin → Attendance → Teachers). Mounted at /api/teacher-attendance. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { plainQuery, str } = require('../middleware/fieldRules');
const { validate, body, query, oneOf } = require('../middleware/validate');
const ta = require('../controllers/teacherAttendanceController');
const { TEACHER_ATTENDANCE_STATUSES } = require('../models/TeacherAttendance');

router.use(requireAuth, plainQuery);

const monthQ = query('month').optional({ values: 'falsy' }).matches(/^\d{4}-\d{2}$/).withMessage('must be YYYY-MM');
const deptQ = query('departmentId').optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id');
const hhmm = (f) => body(f).optional({ values: 'falsy' }).matches(/^([01]\d|2[0-3]):[0-5]\d$/).withMessage('must be HH:MM');
const VIEW = ['admin.teacher_attendance.view', 'admin.teacher_attendance.manage'];

router.get('/me', requireRole('Teacher'), validate(monthQ), ta.mine);
router.get('/', requirePermission(...VIEW), validate(query('date').optional({ values: 'falsy' }).isISO8601().withMessage('must be a date'), deptQ), ta.register);
router.put('/', requirePermission('admin.teacher_attendance.manage'), validate(
  body('date').isISO8601().withMessage('must be a date'),
  body('records').isArray({ max: 2000 }).withMessage('must be a list'),
  body('records.*.teacherId').isMongoId().withMessage('must be a valid id'),
  body('records.*.status').isIn(TEACHER_ATTENDANCE_STATUSES).withMessage(`must be one of: ${TEACHER_ATTENDANCE_STATUSES.join(', ')}`),
  hhmm('records.*.checkIn'), hhmm('records.*.checkOut'), str('records.*.remarks', 300),
), ta.saveRegister);
router.get('/report', requirePermission(...VIEW), validate(monthQ, deptQ, oneOf('format', ['csv', 'xlsx'], { optional: true, location: query })), ta.monthlyReport);

module.exports = router;
