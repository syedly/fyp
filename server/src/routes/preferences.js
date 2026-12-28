/** Student portal settings (own data only). Mounted at /api/preferences. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { validate, body, idParam, oneOf } = require('../middleware/validate');
const { plainQuery, str } = require('../middleware/fieldRules');
const {
  NOTIFICATION_GROUPS, DASHBOARD_WIDGETS, COURSE_COLORS, TEXT_SIZES, CONTRASTS, MOTIONS, TIMETABLE_VIEWS,
} = require('../constants/studentPreferences');
const c = require('../controllers/preferenceController');

const listOf = (field, values) => [
  body(field).optional().isArray({ max: values.length * 2 }).withMessage('must be a list'),
  body(`${field}.*`).isString().withMessage('must be text').bail().isIn(values).withMessage(`must be one of: ${values.join(', ')}`),
];
const phone = (field) => body(field).optional({ values: 'falsy' }).isString().withMessage('must be text').bail().trim()
  .matches(/^\+?[0-9][0-9 ()-]{6,19}$/).withMessage('must be a phone number, for example 0300 1234567');

router.use(requireAuth, plainQuery, requireRole('Student'));

router.get('/', c.get);
router.patch('/', validate(
  ...listOf('mutedNotifications', NOTIFICATION_GROUPS.map((g) => g.key)),
  ...listOf('hiddenWidgets', DASHBOARD_WIDGETS.map((w) => w.key)),
  oneOf('textSize', TEXT_SIZES, { optional: true }),
  oneOf('contrast', CONTRASTS, { optional: true }),
  oneOf('motion', MOTIONS, { optional: true }),
  oneOf('timetableView', TIMETABLE_VIEWS, { optional: true }),
), c.update);
router.patch('/contact', validate(
  phone('phone'), phone('emergencyPhone'), str('address', 300), str('emergencyName', 100), str('emergencyRelation', 40),
  body('personalEmail').optional({ values: 'falsy' }).isString().withMessage('must be text').bail().trim().isEmail().withMessage('must be a valid email').isLength({ max: 254 }).withMessage('is too long'),
), c.updateContact);
router.put('/courses/:offeringId', validate(
  idParam('offeringId'), str('nickname', 40), oneOf('color', ['', ...COURSE_COLORS], { optional: true }),
), c.setCourse);

module.exports = router;
