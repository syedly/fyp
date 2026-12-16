/** HR (UMS Phase 6). Mounted at /api/hr. /me is self-service for teachers and staff with a linked record. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { plainQuery, str, num, date } = require('../middleware/fieldRules');
const { validate, body, query, idParam, text, oneOf, intIn } = require('../middleware/validate');
const h = require('../controllers/hrController');
const sa = require('../controllers/staffAttendanceController');
const { STAFF_ATTENDANCE_STATUSES } = require('../models/StaffAttendance');

router.use(requireAuth, plainQuery);
const staffRules = (optional) => [
  text('name', { max: 120, optional }), text('designation', { max: 120, optional }),
  body('email').optional({ values: 'falsy' }).isEmail().withMessage('must be a valid email').isLength({ max: 200 }),
  str('phone', 30), str('cnic', 20), str('office', 60), str('notes', 2000), date('joiningDate'), num('basicPay', 0, 100000000), intIn('annualLeaveDays', 0, 365, { optional: true }),
  body('departmentId').optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id'),
  oneOf('category', ['Teaching', 'Non-teaching', 'Administrative'], { optional: true }),
  oneOf('employmentType', ['Permanent', 'Contract', 'Visiting'], { optional: true }),
  oneOf('status', ['Active', 'On Leave', 'Resigned', 'Retired'], { optional: true }),
];
const leaveRules = [oneOf('type', ['Casual', 'Sick', 'Annual', 'Other']), body('from').isISO8601().withMessage('must be a date').toDate(), body('to').isISO8601().withMessage('must be a date').toDate(), text('reason', { max: 1000 })];

router.get('/me', requireRole('Teacher', 'Admin'), h.myRecord);
router.post('/me/leaves', requireRole('Teacher', 'Admin'), validate(...leaveRules), h.applyMyLeave);
const monthQ = query('month').optional({ values: 'falsy' }).matches(/^\d{4}-\d{2}$/).withMessage('must be YYYY-MM');
router.get('/me/attendance', requireRole('Teacher', 'Admin'), validate(monthQ), sa.myAttendance);

// Staff and teacher attendance (spec v2 Phase 10)
const categoryQ = oneOf('category', ['Teaching', 'Non-teaching', 'Administrative'], { optional: true, location: query });
const hhmm = (f) => body(f).optional({ values: 'falsy' }).matches(/^([01]\d|2[0-3]):[0-5]\d$/).withMessage('must be HH:MM');
router.get('/attendance', requirePermission('hr.attendance.view', 'hr.attendance.manage'), validate(
  query('date').optional({ values: 'falsy' }).isISO8601().withMessage('must be a date'), categoryQ, query('departmentId').optional({ values: 'falsy' }).isMongoId(),
), sa.register);
router.put('/attendance', requirePermission('hr.attendance.manage'), validate(
  body('date').isISO8601().withMessage('must be a date'),
  body('records').isArray({ max: 2000 }).withMessage('must be a list'),
  body('records.*.staffId').isMongoId().withMessage('must be a valid id'),
  body('records.*.status').isIn(STAFF_ATTENDANCE_STATUSES).withMessage(`must be one of: ${STAFF_ATTENDANCE_STATUSES.join(', ')}`),
  hhmm('records.*.checkIn'), hhmm('records.*.checkOut'), str('records.*.remarks', 300),
), sa.saveRegister);
router.get('/attendance/report', requirePermission('hr.attendance.view', 'hr.attendance.manage'), validate(
  monthQ, categoryQ, query('departmentId').optional({ values: 'falsy' }).isMongoId(), oneOf('format', ['csv', 'xlsx'], { optional: true, location: query }),
), sa.monthlyReport);

router.get('/departments', requirePermission('hr.staff.view', 'hr.staff.manage'), h.departments);
router.get('/staff', requirePermission('hr.staff.view', 'hr.staff.manage'), validate(query('q').optional().isLength({ max: 60 }), oneOf('category', ['Teaching', 'Non-teaching', 'Administrative'], { optional: true, location: query }), oneOf('status', ['Active', 'On Leave', 'Resigned', 'Retired'], { optional: true, location: query })), h.listStaff);
router.get('/staff/export', requirePermission('hr.staff.view', 'hr.staff.manage'), h.exportStaff);
router.post('/staff', requirePermission('hr.staff.manage'), validate(...staffRules(false)), h.createStaff);
router.patch('/staff/:id', requirePermission('hr.staff.manage'), validate(idParam(), ...staffRules(true)), h.updateStaff);

router.get('/leaves', requirePermission('hr.leave.review', 'hr.staff.view'), validate(oneOf('status', ['Pending', 'Approved', 'Rejected'], { optional: true, location: query }), query('staffId').optional().isMongoId()), h.listLeaves);
router.post('/leaves', requirePermission('hr.leave.review'), validate(body('staffId').isMongoId().withMessage('must be a valid id'), ...leaveRules), h.createLeave);
router.patch('/leaves/:id', requirePermission('hr.leave.review'), validate(idParam(), oneOf('status', ['Approved', 'Rejected']), str('remarks', 1000)), h.decideLeave);

module.exports = router;
