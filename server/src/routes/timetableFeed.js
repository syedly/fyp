/** A student's timetable for calendar apps (Google Calendar, Outlook, phones). No login: the address holds a secret key. */
const router = require('express').Router();
const { validate, idParam, param } = require('../middleware/validate');
const { feedLimiter } = require('../middleware/rateLimiter');
const { calendarFeed } = require('../controllers/timetableController');

router.get('/:id/:file', feedLimiter, validate(idParam(), param('file').matches(/^[\w-]{32}\.ics$/).withMessage('is not a calendar link')), calendarFeed);

module.exports = router;
