/**
 * Finance (Accounts office) and student fee records. Mounted at /api/finance.
 * Office routes: finance.* permissions (Admins only; Super Admin always). /my routes: the signed-in student only.
 */
const router = require('express').Router();
const mongoose = require('mongoose');
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { validate, body, query, param, idParam, text, oneOf } = require('../middleware/validate');
const { plainQuery } = require('../middleware/fieldRules');
const c = require('../controllers/financeController');
const p = require('../controllers/feePlanController');

router.use(requireAuth, plainQuery);

const student = requireRole('Student');
const optQId = (n) => query(n).optional().isMongoId().withMessage('must be a valid id');
const money = (field, { optional = true, min = 0 } = {}) => (optional ? body(field).optional() : body(field).exists().withMessage('is required'))
  .isFloat({ min, max: 10000000 }).withMessage(`must be an amount from ${min}`).toFloat();
const itemRules = (optional) => [
  (optional ? body('items').optional() : body('items').exists().withMessage('is required')).isArray({ min: 1, max: 30 }).withMessage('must have 1–30 fee heads'),
  body('items.*.head').isString().withMessage('is required').bail().trim().isLength({ min: 1, max: 80 }).withMessage('must be 1–80 characters'),
  body('items.*.amount').isFloat({ min: 0, max: 10000000 }).withMessage('must be an amount from 0'),
];
const listRules = [
  optQId('programId'), optQId('semesterId'), optQId('studentId'), optQId('feeStructureId'),
  oneOf('status', ['Unpaid', 'Partial', 'Paid', 'Cancelled', 'Overdue'], { optional: true, location: query }),
  query('search').optional().isLength({ max: 100 }), query('page').optional().isInt({ min: 1, max: 10000 }), query('limit').optional().isInt({ min: 1, max: 100 }),
];

/* Student */
router.get('/my', student, c.myFees);
router.get('/my/vouchers/:id/pdf', student, validate(idParam()), c.myVoucherPdf);
router.post('/my/vouchers/:id/pay', student, validate(idParam(), oneOf('scope', ['installment', 'all'], { optional: true })), c.payOnline);
router.get('/my/vouchers/:id/plans', student, validate(idParam()), p.myPlanOptions);
router.post('/my/vouchers/:id/plan', student, validate(idParam(), body('planId').isMongoId().withMessage('must be a valid id')), p.chooseMyPlan);

/* Installment plans (spec v2 Phase 12) */
const planRules = (optional) => [
  text('name', { max: 80, optional }), text('description', { min: 0, max: 300, optional: true }),
  (optional ? body('installments').optional() : body('installments').exists().withMessage('is required')).isInt({ min: 1, max: 12 }).withMessage('must be 1–12').toInt(),
  body('intervalMonths').optional().isInt({ min: 0, max: 6 }).withMessage('must be 0–6').toInt(),
  body('percents').optional({ values: 'null' }).isArray({ max: 12 }).withMessage('must be a list of shares'),
  body('percents.*').isFloat({ min: 0.01, max: 100 }).withMessage('must be a share from 0.01 to 100').toFloat(),
  money('minAmount'), body('active').optional().isBoolean({ strict: true }).withMessage('must be true or false'),
  body('order').optional().isInt({ min: 0, max: 1000 }).toInt(),
];
router.get('/plans', requirePermission('finance.fees.view', 'finance.fees.manage', 'finance.vouchers.manage'), p.listPlans);
router.post('/plans', requirePermission('finance.fees.manage'), validate(planRules(false)), p.createPlan);
router.patch('/plans/:id', requirePermission('finance.fees.manage'), validate(idParam(), ...planRules(true)), p.updatePlan);

/* Scholarships and concessions */
router.get('/concessions', requirePermission('finance.fees.view', 'finance.vouchers.manage'), validate(optQId('studentId'), oneOf('status', ['Active', 'Revoked'], { optional: true, location: query })), p.listConcessions);
router.post('/concessions', requirePermission('finance.vouchers.manage'), validate(
  body('studentId').isMongoId().withMessage('must be a valid id'), oneOf('kind', ['Scholarship', 'Concession']), text('title', { max: 120 }),
  body('percent').optional({ values: 'falsy' }).isFloat({ min: 0.01, max: 100 }).withMessage('must be 0.01–100').toFloat(), money('amount'),
  body('semesterId').optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id'), text('remarks', { min: 0, max: 500, optional: true }),
), p.createConcession);
router.patch('/concessions/:id', requirePermission('finance.vouchers.manage'), validate(idParam(), oneOf('status', ['Revoked'], { optional: true }), text('remarks', { min: 0, max: 500, optional: true })), p.updateConcession);

/* Fee reminders (also sent daily by the server) */
router.post('/reminders', requirePermission('finance.vouchers.manage', 'finance.payments.record'), validate(body('days').optional().isInt({ min: 0, max: 30 }).withMessage('must be 0–30').toInt()), p.remindNow);

/* Fee structures */
router.get('/structures', requirePermission('finance.fees.view', 'finance.fees.manage', 'finance.vouchers.manage'), validate(optQId('programId'), oneOf('status', ['Active', 'Archived'], { optional: true, location: query })), c.listStructures);
router.post('/structures', requirePermission('finance.fees.manage'), validate(
  text('title', { max: 120 }), body('programId').isMongoId().withMessage('must be a valid id'),
  body('semesterNumber').isInt({ min: 1, max: 12 }).withMessage('must be 1–12').toInt(),
  body('sessionId').optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id'),
  ...itemRules(false), body('dueDays').optional().isInt({ min: 0, max: 120 }).toInt(), money('lateFinePerDay'), money('maxFine'),
), c.createStructure);
router.patch('/structures/:id', requirePermission('finance.fees.manage'), validate(
  idParam(), text('title', { max: 120, optional: true }), ...itemRules(true), body('dueDays').optional().isInt({ min: 0, max: 120 }).toInt(),
  money('lateFinePerDay'), money('maxFine'), oneOf('status', ['Active', 'Archived'], { optional: true }),
  body('programId').not().exists().withMessage('cannot be changed'), body('semesterNumber').not().exists().withMessage('cannot be changed'),
), c.updateStructure);

/* Vouchers and payments */
router.get('/vouchers', requirePermission('finance.fees.view', 'finance.vouchers.manage', 'finance.payments.record', 'finance.reports.view'), validate(listRules), c.listVouchers);
router.get('/vouchers/export', requirePermission('finance.reports.view', 'finance.vouchers.manage'), validate(listRules), c.exportVouchers);
router.post('/vouchers/generate', requirePermission('finance.vouchers.manage'), validate(
  body('feeStructureId').isMongoId().withMessage('must be a valid id'), body('semesterId').isMongoId().withMessage('must be a valid id'),
  body('dueDate').optional({ values: 'falsy' }).isISO8601().withMessage('must be a date'),
  body('studentIds').optional().isArray({ max: 2000 }), body('studentIds.*').isMongoId().withMessage('must be a valid id'),
), c.generateVouchers);
router.post('/vouchers', requirePermission('finance.vouchers.manage'), validate(
  body('studentId').isMongoId().withMessage('must be a valid id'), text('title', { max: 120 }), ...itemRules(false),
  body('dueDate').isISO8601().withMessage('must be a date'), body('semesterId').optional({ values: 'falsy' }).isMongoId(), body('programId').optional({ values: 'falsy' }).isMongoId(),
  money('lateFinePerDay'), money('maxFine'), text('remarks', { min: 0, max: 500, optional: true }),
), c.createVoucher);
router.get('/vouchers/:id', requirePermission('finance.fees.view', 'finance.vouchers.manage', 'finance.payments.record'), validate(idParam()), c.getVoucher);
router.get('/vouchers/:id/pdf', requirePermission('finance.fees.view', 'finance.vouchers.manage', 'finance.payments.record'), validate(idParam()), c.officeVoucherPdf);
router.patch('/vouchers/:id', requirePermission('finance.vouchers.manage'), validate(
  idParam(), money('discount'), body('dueDate').optional().isISO8601().withMessage('must be a date'),
  body('waiveFine').optional().isBoolean({ strict: true }), oneOf('status', ['Cancelled'], { optional: true }), text('remarks', { min: 0, max: 500, optional: true }),
), c.updateVoucher);
router.put('/vouchers/:id/plan', requirePermission('finance.vouchers.manage'), validate(
  idParam(), body('planId').custom((v) => v === null || mongoose.isValidObjectId(v)).withMessage('must be a plan id or null'),
  body('firstDueDate').optional({ values: 'falsy' }).isISO8601().withMessage('must be a date'),
), p.setVoucherPlan);
router.post('/vouchers/:id/payments', requirePermission('finance.payments.record'), validate(
  idParam(), money('amount', { optional: false, min: 1 }), oneOf('method', ['Cash', 'Bank', 'Cheque', 'Online']), text('reference', { min: 0, max: 100, optional: true }),
), c.addPayment);

/* Reports */
router.get('/summary', requirePermission('finance.reports.view', 'finance.fees.view'), validate(optQId('semesterId'), optQId('programId')), c.summary);
router.get('/defaulters', requirePermission('finance.reports.view', 'finance.fees.view'), c.defaulters);
router.get('/students/:studentId', requirePermission('finance.fees.view', 'finance.payments.record'), validate(param('studentId').isMongoId().withMessage('must be a valid id')), c.studentRecord);

module.exports = router;
