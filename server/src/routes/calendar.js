/** University calendar (events on every dashboard). Mounted at /api/calendar. */
const router = require('express').Router();
const { cacheGet } = require('../services/responseCache');
const requireAuth = require('../middleware/auth');
const { requirePermission } = require('../middleware/requirePermission');
const { validate, body, query, idParam, oneOf } = require('../middleware/validate');
const { plainQuery } = require('../middleware/fieldRules');
const CalendarEvent = require('../models/CalendarEvent');
const c = require('../controllers/calendarController');

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const day = (f, required) => (required ? body(f).isISO8601().withMessage('must be a date (YYYY-MM-DD)') : body(f).optional({ values: 'falsy' }).isISO8601().withMessage('must be a date (YYYY-MM-DD)'));
const rules = (creating) => [
  creating
    ? body('title').isString().withMessage('is required').bail().trim().isLength({ min: 1, max: 150 }).withMessage('must be 1–150 characters')
    : body('title').optional().isString().bail().trim().isLength({ min: 1, max: 150 }).withMessage('must be 1–150 characters'),
  body('description').optional().isString().isLength({ max: 1000 }).withMessage('must be at most 1000 characters'),
  oneOf('type', CalendarEvent.EVENT_TYPES, { optional: true }),
  oneOf('audience', CalendarEvent.AUDIENCES, { optional: true }),
  day('startDate', creating), day('endDate', false),
  body(['startTime', 'endTime']).optional({ values: 'falsy' }).matches(HHMM).withMessage('must be HH:MM'),
  body('location').optional().isString().isLength({ max: 120 }).withMessage('must be at most 120 characters'),
  body('scope').optional({ values: 'null' }).isObject().withMessage('must be an object'),
  body('notify').optional().isBoolean().withMessage('must be true or false'),
];

router.use(requireAuth, plainQuery);

// Everyone signed in: the events meant for them.
router.get('/events', validate(
  query('from').optional({ values: 'falsy' }).isISO8601().withMessage('must be a date'),
  query('to').optional({ values: 'falsy' }).isISO8601().withMessage('must be a date'),
), cacheGet(), c.listEvents);

// Super Admin, or staff holding the calendar permission.
router.post('/events', requirePermission('admin.calendar.manage'), validate(...rules(true)), c.createEvent);
router.patch('/events/:id', requirePermission('admin.calendar.manage'), validate(idParam(), ...rules(false)), c.updateEvent);
router.delete('/events/:id', requirePermission('admin.calendar.manage'), validate(idParam()), c.deleteEvent);

module.exports = router;
