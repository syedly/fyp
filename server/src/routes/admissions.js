/** Admission office (UMS Phase 6). Mounted at /api/admissions. The /public routes need no sign-in. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const { requirePermission } = require('../middleware/requirePermission');
const { DOCUMENTS } = require('../models/AdmissionApplication');
const { plainQuery, str, strs, num, date } = require('../middleware/fieldRules');
const { admissionLimiter, emailCodeLimiter, officeEmailLimiter } = require('../middleware/rateLimiter');
const { validate, body, query, idParam, text, oneOf } = require('../middleware/validate');
const a = require('../controllers/admissionController');

const STATUSES = ['Submitted', 'UnderReview', 'Accepted', 'Approved', 'Rejected'];
// Same normalisation everywhere, so the verified email matches the one on the application.
const emailField = (optional) => (optional ? body('email').optional() : body('email').exists().withMessage('is required'))
  .isString().withMessage('must be text').bail().trim().isEmail().withMessage('must be a valid email').isLength({ max: 200 }).normalizeEmail({ gmail_remove_dots: false });
const applicant = (optional) => [
  text('name', { max: 120, optional }),
  emailField(optional),
  (optional ? body('programId').optional() : body('programId').exists().withMessage('is required')).isMongoId().withMessage('must be a valid id'),
  body('sessionId').optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id'),
  str('phone', 30), str('cnic', 20), str('address', 500), str('previousQualification', 200), date('dateOfBirth'), num('marksPercent', 0, 100),
  oneOf('gender', ['Male', 'Female', 'Other', ''], { optional: true }),
];

// Details the office adds when the applicant comes in.
const officeDetails = [str('fatherName', 120), str('guardianPhone', 30), ...strs('documents', 60, DOCUMENTS.length), body('documents.*').isIn(DOCUMENTS).withMessage(`must be one of: ${DOCUMENTS.join(', ')}`)];
// The visit an accepted applicant is asked to make.
const realDay = (v) => { const d = new Date(`${v}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v; };
const visit = [
  body('visitDate').optional({ values: 'falsy' }).isString().withMessage('must be text').bail().matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('must be a date like 2027-01-31').bail().custom(realDay).withMessage('is not a real date'),
  body('visitTime').optional({ values: 'falsy' }).isString().withMessage('must be text').bail().matches(/^([01]\d|2[0-3]):[0-5]\d$/).withMessage('must be a time like 14:30'),
  ...strs('requiredDocuments', 60, DOCUMENTS.length), body('requiredDocuments.*').isIn(DOCUMENTS).withMessage(`must be one of: ${DOCUMENTS.join(', ')}`), str('otherDocuments', 200),
];

router.get('/public', a.publicInfo);
// Online form: verify the email with a code first, then apply with the token the check returns.
// On a server without an email service there is no code; the controller decides whether the token is needed.
router.post('/public/email-code', emailCodeLimiter, validate(emailField(false)), a.sendCode);
router.post('/public/email-code/verify', emailCodeLimiter, validate(emailField(false), body('code').isString().withMessage('is required').bail().trim().matches(/^\d{6}$/).withMessage('must be the 6-digit code')), a.verifyCode);
router.post('/public/apply', admissionLimiter, validate(...applicant(false), body('verificationToken').optional().isString().withMessage('must be text').bail().isLength({ max: 2000 }).withMessage('is too long')), a.apply);

const office = [requireAuth, plainQuery];
const view = requirePermission('admission.applications.view', 'admission.applications.review');
const review = requirePermission('admission.applications.review');

router.get('/', ...office, view, validate(oneOf('status', STATUSES, { optional: true, location: query }), query('programId').optional().isMongoId().withMessage('must be a valid id'), query('q').optional().isLength({ max: 60 })), a.list);
router.get('/export', ...office, view, validate(oneOf('status', STATUSES, { optional: true, location: query })), a.exportCsv);
router.post('/', ...office, review, validate(...applicant(false), ...officeDetails), a.create);
router.get('/pending', ...office, view, a.pending);
router.get('/:id', ...office, view, validate(idParam()), a.getOne);
router.get('/:id/sections', ...office, view, validate(idParam()), a.sectionsFor);
router.patch('/:id', ...office, review, validate(idParam(), ...applicant(true), ...officeDetails, ...visit, oneOf('status', ['UnderReview', 'Accepted', 'Rejected'], { optional: true }), str('remarks', 2000)), a.update);
router.post('/:id/email', ...office, review, officeEmailLimiter, validate(idParam(), text('subject', { min: 3, max: 120 }).matches(/^[^\r\n]*$/).withMessage('must be one line'), text('message', { min: 5, max: 4000 })), a.emailOne);
router.post('/:id/approve', ...office, review, validate(idParam(), body('sectionId').isMongoId().withMessage('must be a valid id'), str('remarks', 2000)), a.approve);

module.exports = router;
