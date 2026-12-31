/** Makeup class applications and sessions (spec v2 Phase 9). Mounted at /api/makeup. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { validate, body, query, idParam, oneOf, intIn, text } = require('../middleware/validate');
const { plainQuery, str, strs } = require('../middleware/fieldRules');
const { MAKEUP_STATUSES } = require('../models/MakeupRequest');
const { MISSED_STATUSES } = require('../models/MissedClass');
const c = require('../controllers/makeupController');

const minute = (f, optional = false) => intIn(f, 0, 1440, { optional });
const dateField = (f, optional = true) => (optional ? body(f).optional({ values: 'falsy' }) : body(f)).isISO8601().withMessage('must be a date');

router.use(requireAuth, plainQuery);

// Teacher
router.get('/context', requireRole('Teacher'), c.context);
router.post('/requests', requireRole('Teacher'), validate(
  body('offeringId').isMongoId().withMessage('must be a valid id'),
  text('reason', { min: 5, max: 2000 }),
  intIn('classesRequired', 1, 50),
  body('estimatedHours').optional({ values: 'falsy' }).isFloat({ min: 0, max: 200 }).withMessage('must be 0 to 200'),
  intIn('totalTopics', 0, 500, { optional: true }), intIn('completedTopics', 0, 500, { optional: true }),
  oneOf('reasonType', ['Missed classes', 'More time needed', 'Holidays', 'Cancelled lectures', 'Syllabus behind', 'Other'], { optional: true }),
  oneOf('mode', ['One-time', 'Multiple', 'Weekly recurring'], { optional: true }),
  body('preferredDays').optional().isArray({ max: 7 }).withMessage('must be a list of days'), body('preferredDays.*').isInt({ min: 0, max: 6 }).withMessage('must be a day 0-6'),
  ...strs('preferredSlots', 40, 10), str('remarks', 1000),
), c.createRequest);

// Lists (teacher: own; admins: by permission / department)
router.get('/requests', validate(oneOf('status', MAKEUP_STATUSES, { optional: true, location: query })), c.listRequests);
router.get('/requests/:id', validate(idParam()), c.getRequest);
router.post('/requests/:id/cancel', validate(idParam(), str('reason', 500)), c.cancelRequest);

// Coordinator / office
router.post('/requests/:id/review', requirePermission('dept.makeup.review', 'admin.makeup.approve'), validate(idParam(), str('remarks', 1000), str('recommendedSlots', 500)), c.reviewRequest);
router.post('/requests/:id/decide', requirePermission('admin.makeup.approve'), validate(idParam(), oneOf('decision', ['Approved', 'Rejected']), str('reason', 1000)), c.decideRequest);
router.post('/requests/:id/preview', requirePermission('admin.makeup.schedule'), validate(
  idParam(), oneOf('recurrence', ['once', 'weekly', 'weekdays', 'custom']), dateField('startDate'), intIn('count', 1, 60, { optional: true }),
  body('weekdays').optional().isArray({ max: 7 }), body('weekdays.*').isInt({ min: 0, max: 6 }),
  body('dates').optional().isArray({ max: 60 }), body('dates.*').isISO8601().withMessage('must be a date'),
  minute('startMin'), minute('endMin'), body('roomId').optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id'),
), c.previewRequest);
router.post('/requests/:id/sessions', requirePermission('admin.makeup.schedule'), validate(
  idParam(), str('title', 200), body('sessions').isArray({ min: 1, max: 60 }).withMessage('must list 1 to 60 sessions'),
  body('sessions.*.date').isISO8601().withMessage('must be a date'), body('sessions.*.startMin').isInt({ min: 0, max: 1440 }), body('sessions.*.endMin').isInt({ min: 0, max: 1440 }),
  body('sessions.*.roomId').isMongoId().withMessage('must be a valid id'),
), c.scheduleRequest);

// Classes cancelled by a holiday or the office, and their makeup (teacher: own; admins: by permission and department)
const optId = (f) => query(f).optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id');
const sessionRules = [body('date').isISO8601().withMessage('must be a date'), minute('startMin'), minute('endMin')];
router.get('/missed', requireRole('Admin', 'Teacher'), validate(
  oneOf('status', MISSED_STATUSES, { optional: true, location: query }), ...['semesterId', 'facultyId', 'departmentId', 'programId', 'sectionId', 'teacherId', 'courseId'].map(optId),
  query('search').optional().isString().isLength({ max: 80 }), query('from').optional({ values: 'falsy' }).isISO8601(), query('to').optional({ values: 'falsy' }).isISO8601(),
  query('page').optional().isInt({ min: 1, max: 10000 }), query('limit').optional().isInt({ min: 1, max: 100 }),
), c.listMissed);
router.post('/missed', requirePermission('admin.makeup.schedule', 'admin.timetable.manage'), validate(
  body('offeringId').isMongoId().withMessage('must be a valid id'), body('date').isISO8601().withMessage('must be a date'), text('reason', { min: 3, max: 300 }),
), c.cancelRegular);
router.post('/missed/:id/check', requirePermission('admin.makeup.schedule'), validate(idParam(), ...sessionRules, body('roomId').optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id')), c.checkMissed);
router.post('/missed/:id/schedule', requirePermission('admin.makeup.schedule'), validate(idParam(), ...sessionRules, body('roomId').isMongoId().withMessage('must be a valid id'), str('title', 200)), c.scheduleMissed);
router.post('/missed/:id/restore', requirePermission('admin.makeup.schedule', 'admin.timetable.manage'), validate(idParam()), c.restoreRegular);

router.get('/report.csv', requirePermission('admin.makeup.view', 'admin.makeup.approve', 'admin.makeup.schedule', 'dept.makeup.review'), c.report);

// Sessions
router.get('/sessions', validate(oneOf('status', ['Scheduled', 'Completed', 'Cancelled'], { optional: true, location: query }), query('requestId').optional({ values: 'falsy' }).isMongoId(), query('from').optional({ values: 'falsy' }).isISO8601(), query('to').optional({ values: 'falsy' }).isISO8601()), c.listSessions);
router.get('/sessions/:id', validate(idParam()), c.getSession);
router.patch('/sessions/:id', requirePermission('admin.makeup.schedule'), validate(idParam(), dateField('date'), minute('startMin', true), minute('endMin', true), body('roomId').optional({ values: 'falsy' }).isMongoId()), c.rescheduleSession);
router.post('/sessions/:id/cancel', requirePermission('admin.makeup.schedule'), validate(idParam(), str('reason', 500)), c.cancelSession);
router.put('/sessions/:id/attendance', requireRole('Teacher'), validate(
  idParam(), body('records').isArray({ max: 500 }).withMessage('must be a list'), body('records.*.studentId').isMongoId().withMessage('must be a valid id'),
  body('records.*.status').isIn(['Present', 'Absent', 'Late', 'Approved Leave']).withMessage('must be Present, Absent, Late or Approved Leave'),
), c.saveAttendance);
router.post('/sessions/:id/complete', requireRole('Teacher'), validate(idParam(), body('topicIds').optional().isArray({ max: 200 }), body('topicIds.*').isMongoId(), str('notes', 1000)), c.completeSession);

module.exports = router;
