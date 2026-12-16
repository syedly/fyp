/** HR (UMS Phase 6). Mounted at /api/hr. /me is self-service for teachers and staff with a linked record. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { plainQuery, str, num, date } = require('../middleware/fieldRules');
const { validate, body, query, idParam, text, oneOf, intIn } = require('../middleware/validate');
const h = require('../controllers/hrController');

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

router.get('/departments', requirePermission('hr.staff.view', 'hr.staff.manage'), h.departments);
router.get('/staff', requirePermission('hr.staff.view', 'hr.staff.manage'), validate(query('q').optional().isLength({ max: 60 }), oneOf('category', ['Teaching', 'Non-teaching', 'Administrative'], { optional: true, location: query }), oneOf('status', ['Active', 'On Leave', 'Resigned', 'Retired'], { optional: true, location: query })), h.listStaff);
router.get('/staff/export', requirePermission('hr.staff.view', 'hr.staff.manage'), h.exportStaff);
router.post('/staff', requirePermission('hr.staff.manage'), validate(...staffRules(false)), h.createStaff);
router.patch('/staff/:id', requirePermission('hr.staff.manage'), validate(idParam(), ...staffRules(true)), h.updateStaff);

router.get('/leaves', requirePermission('hr.leave.review', 'hr.staff.view'), validate(oneOf('status', ['Pending', 'Approved', 'Rejected'], { optional: true, location: query }), query('staffId').optional().isMongoId()), h.listLeaves);
router.post('/leaves', requirePermission('hr.leave.review'), validate(body('staffId').isMongoId().withMessage('must be a valid id'), ...leaveRules), h.createLeave);
router.patch('/leaves/:id', requirePermission('hr.leave.review'), validate(idParam(), oneOf('status', ['Approved', 'Rejected']), str('remarks', 1000)), h.decideLeave);

module.exports = router;
