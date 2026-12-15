/** System settings. Mounted at /api/settings. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const { requirePermission } = require('../middleware/requirePermission');
const { validate, body } = require('../middleware/validate');
const { str } = require('../middleware/fieldRules');
const s = require('../controllers/settingsController');

router.get('/public', requireAuth, s.getPublicSettings);
router.get('/', requireAuth, requirePermission('admin.settings.view', 'admin.settings.edit'), s.getAllSettings);
router.patch('/', requireAuth, requirePermission('admin.settings.edit'), validate(
  str('universityName', 150), str('universityShortName', 40), str('address', 300), str('contactPhone', 40),
  body('contactEmail').optional({ values: 'falsy' }).isEmail().withMessage('must be a valid email'),
  body('attendanceThreshold').optional().isInt({ min: 0, max: 100 }).withMessage('must be a whole number from 0 to 100').toInt(),
), s.updateSettings);

module.exports = router;
