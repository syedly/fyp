const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { validate, body, idParam, intIn } = require('../middleware/validate');
const { openAttendance, getActiveSession, checkIn, getAttendanceRecords } = require('../controllers/attendanceController');

const openRules = [
  idParam('courseId'),
  intIn('durationMinutes', 1, 180, { optional: true }),
  body('geoFence').optional().isObject().withMessage('must be an object'),
  body('geoFence.enabled').optional().isBoolean({ strict: true }).withMessage('must be true or false'),
  body('geoFence.centerLat').if(body('geoFence.enabled').equals('true')).isFloat({ min: -90, max: 90 }).withMessage('must be a latitude'),
  body('geoFence.centerLng').if(body('geoFence.enabled').equals('true')).isFloat({ min: -180, max: 180 }).withMessage('must be a longitude'),
  body('geoFence.radiusMeters').if(body('geoFence.enabled').equals('true')).isInt({ min: 10, max: 5000 }).withMessage('must be 10–5000 metres'),
];
const checkInRules = [
  idParam(),
  body('sessionCode').isString().withMessage('is required').bail().matches(/^\d{4}$/).withMessage('must be the 4-digit code'),
  body('lat').optional().isFloat({ min: -90, max: 90 }).withMessage('must be a latitude').toFloat(),
  body('lng').optional().isFloat({ min: -180, max: 180 }).withMessage('must be a longitude').toFloat(),
];

router.post('/:courseId/attendance/open', requireAuth, requireRole('Teacher'), validate(openRules), openAttendance);
router.get('/:courseId/attendance/active', requireAuth, requireRole('Student'), validate(idParam('courseId')), getActiveSession);
router.get('/:courseId/attendance', requireAuth, requireRole('Teacher'), validate(idParam('courseId')), getAttendanceRecords);
router.post('/:id/checkin', requireAuth, requireRole('Student'), validate(checkInRules), checkIn);

module.exports = router;
