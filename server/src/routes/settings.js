/** System settings. Mounted at /api/settings. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const { requirePermission } = require('../middleware/requirePermission');
const { validate, body, oneOf } = require('../middleware/validate');
const intIn = (f, min, max) => body(f).optional().isInt({ min, max }).withMessage(`must be a whole number from ${min} to ${max}`).toInt();
const bool = (f) => body(f).optional().isBoolean().withMessage('must be true or false').toBoolean();
const { str } = require('../middleware/fieldRules');
const s = require('../controllers/settingsController');

router.get('/public', requireAuth, s.getPublicSettings);
router.get('/', requireAuth, requirePermission('admin.settings.view', 'admin.settings.edit'), s.getAllSettings);
router.patch('/', requireAuth, requirePermission('admin.settings.edit'), validate(
  str('universityName', 150), str('universityShortName', 40), str('address', 300), str('contactPhone', 40),
  body('contactEmail').optional({ values: 'falsy' }).isEmail().withMessage('must be a valid email'),
  body('attendanceThreshold').optional().isInt({ min: 0, max: 100 }).withMessage('must be a whole number from 0 to 100').toInt(),
  body('attendanceLateWeight').optional().isInt({ min: 0, max: 100 }).withMessage('must be a whole number from 0 to 100').toInt(),
  oneOf('attendanceLeavePolicy', ['Excused', 'Present', 'Absent'], { optional: true }),
  body('passwordPolicy').optional().isObject().withMessage('must be an object'),
  body('passwordPolicy.minLength').if(body('passwordPolicy').exists()).isInt({ min: 6, max: 64 }).withMessage('must be a whole number from 6 to 64').toInt(),
  bool('passwordPolicy.requireUppercase'), bool('passwordPolicy.requireNumber'), bool('passwordPolicy.requireSymbol'),
  body('academicCalendar').optional().isArray({ max: 200 }).withMessage('must be a list of at most 200 events'),
  body('academicCalendar.*.title').isString().withMessage('is required').bail().trim().isLength({ min: 1, max: 200 }).withMessage('must be 1–200 characters'),
  body('academicCalendar.*.type').optional().isIn(['Semester', 'Exam', 'Holiday', 'Event', 'Deadline']).withMessage('is not a known event type'),
  body('academicCalendar.*.startDate').isISO8601().withMessage('must be a date').toDate(),
  body('academicCalendar.*.endDate').optional({ values: 'falsy' }).isISO8601().withMessage('must be a date').toDate(),
  intIn('libraryLoanDays', 1, 180), intIn('libraryFinePerDay', 0, 10000), intIn('libraryMaxBooks', 1, 50), bool('admissionsOpen'),
  intIn('maxTeachingCreditHours', 1, 60), bool('allowWorkloadOverride'), oneOf('mergedWorkloadPolicy', ['once', 'each'], { optional: true }),
), s.updateSettings);

module.exports = router;
