/** Official timetable + classrooms (spec v2 Phase 9). Mounted at /api/timetable. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { validate, body, query, idParam, oneOf, intIn } = require('../middleware/validate');
const { plainQuery, str, strs, num, id } = require('../middleware/fieldRules');
const c = require('../controllers/timetableController');

const VIEW = ['admin.timetable.view', 'admin.timetable.manage', 'dept.timetable.view'];
const ROOMS_VIEW = ['admin.classrooms.view', 'admin.classrooms.manage', ...VIEW];
const optId = (f) => query(f).optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id');

router.use(requireAuth, plainQuery);

// Everyone signed in
router.get('/slots', c.slots);
router.get('/calendar', validate(optId('semesterId')), c.calendar);
router.get('/my', requireRole('Teacher', 'Student'), c.my);

// Classrooms
const roomRules = [str('roomNumber', 20), str('building', 80), num('floor', 0, 50), num('capacity', 1, 25), ...strs('facilities', 60, 20), oneOf('status', ['Active', 'Inactive'], { optional: true })];
router.get('/classrooms', requirePermission(...ROOMS_VIEW), validate(oneOf('status', ['Active', 'Inactive'], { optional: true, location: query }), query('floor').optional({ values: 'falsy' }).isInt({ min: 0, max: 50 }), query('minCapacity').optional({ values: 'falsy' }).isInt({ min: 1, max: 25 }), query('search').optional().isString().isLength({ max: 20 })), c.listClassrooms);
router.post('/classrooms', requirePermission('admin.classrooms.manage'), validate(body('roomNumber').isString().trim().notEmpty().isLength({ max: 20 }).withMessage('is required'), body('capacity').isInt({ min: 1, max: 25 }).withMessage('must be 1 to 25'), ...roomRules), c.createClassroom);
router.patch('/classrooms/:id', requirePermission('admin.classrooms.manage'), validate(idParam(), ...roomRules), c.updateClassroom);
router.get('/classrooms/:id/schedule', requirePermission(...ROOMS_VIEW), validate(idParam()), c.classroomSchedule);

// Regular weekly classes
router.get('/schedule', requirePermission(...VIEW), validate(optId('semesterId'), optId('sectionId'), optId('teacherId'), optId('roomId')), c.listSchedule);
router.get('/offerings', requirePermission(...VIEW), validate(optId('semesterId'), optId('sectionId')), c.schedulableOfferings);
router.get('/grid', requirePermission(...VIEW, 'admin.makeup.schedule', 'dept.makeup.review'), validate(query('offeringId').isMongoId().withMessage('must be a valid id'), query('weekOf').optional({ values: 'falsy' }).isISO8601().withMessage('must be a date')), c.grid);
const scheduleRules = [intIn('day', 0, 6, { optional: true }), str('slotKey', 4), id('roomId')];
router.post('/schedule', requirePermission('admin.timetable.manage'), validate(
  body('offeringId').isMongoId().withMessage('must be a valid id'), intIn('day', 0, 6), body('slotKey').isString().notEmpty().withMessage('is required'),
  body('roomId').isMongoId().withMessage('must be a valid id'), ...scheduleRules,
), c.createSchedule);
router.patch('/schedule/:id', requirePermission('admin.timetable.manage'), validate(idParam(), ...scheduleRules), c.updateSchedule);
router.delete('/schedule/:id', requirePermission('admin.timetable.manage'), validate(idParam()), c.deleteSchedule);

module.exports = router;
