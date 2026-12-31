/** Official timetable + classrooms (spec v2 Phase 9). Mounted at /api/timetable. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { validate, body, query, idParam, oneOf, intIn } = require('../middleware/validate');
const { plainQuery, str, strs, num, id } = require('../middleware/fieldRules');
const c = require('../controllers/timetableController');
const { cacheGet } = require('../services/responseCache');

const VIEW = ['admin.timetable.view', 'admin.timetable.manage', 'dept.timetable.view'];
const ROOMS_VIEW = ['admin.classrooms.view', 'admin.classrooms.manage', ...VIEW];
const optId = (f) => query(f).optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id');

router.use(requireAuth, plainQuery);

// Everyone signed in
router.get('/slots', c.slots);
router.get('/calendar', validate(optId('semesterId')), c.calendar);
// The 14 dated classes of a course (its teacher, its students, the office)
router.get('/class-plan/:offeringId', validate(idParam('offeringId')), c.offeringClassPlan);
// Classes completed / cancelled / pending of 14 for every course the caller may see
router.get('/progress', validate(...['semesterId', 'facultyId', 'departmentId', 'programId', 'sectionId', 'teacherId', 'courseId'].map(optId),
  query('search').optional().isString().isLength({ max: 80 }), query('page').optional().isInt({ min: 1, max: 10000 }), query('limit').optional().isInt({ min: 1, max: 100 })), c.progress);
router.get('/my', requireRole('Teacher', 'Student'), cacheGet(), c.my);
// A student's own timetable in the printed layout, as a PDF, and as a calendar file. Always the caller's own courses.
router.get('/my/sheet', requireRole('Student'), cacheGet(), c.mySheet);
router.get('/my/sheet/pdf', requireRole('Student'), validate(optId('semesterId')), c.mySheetPdf);
router.get('/my/calendar.ics', requireRole('Student'), c.myCalendarFile);
router.post('/my/calendar-link', requireRole('Student'), validate(body('renew').optional().isBoolean({ strict: true }).withMessage('must be true or false')), c.myCalendarLink);

// Classrooms
const roomRules = [str('roomNumber', 20), str('building', 80), num('floor', 0, 50), num('capacity', 25, 50), ...strs('facilities', 60, 20), oneOf('status', ['Active', 'Inactive'], { optional: true })];
router.get('/classrooms', requirePermission(...ROOMS_VIEW), validate(oneOf('status', ['Active', 'Inactive'], { optional: true, location: query }), query('floor').optional({ values: 'falsy' }).isInt({ min: 0, max: 50 }), query('minCapacity').optional({ values: 'falsy' }).isInt({ min: 1, max: 50 }), query('search').optional().isString().isLength({ max: 20 })), c.listClassrooms);
router.post('/classrooms', requirePermission('admin.classrooms.manage'), validate(body('roomNumber').isString().trim().notEmpty().isLength({ max: 20 }).withMessage('is required'), body('capacity').isInt({ min: 25, max: 50 }).withMessage('must be 25 to 50 seats'), ...roomRules), c.createClassroom);
router.patch('/classrooms/:id', requirePermission('admin.classrooms.manage'), validate(idParam(), ...roomRules), c.updateClassroom);
router.get('/classrooms/:id/schedule', requirePermission(...ROOMS_VIEW), validate(idParam()), c.classroomSchedule);

// Regular weekly classes
router.get('/schedule', requirePermission(...VIEW), validate(optId('semesterId'), optId('sectionId'), optId('teacherId'), optId('roomId')), c.listSchedule);
router.get('/offerings', requirePermission(...VIEW), validate(optId('semesterId'), optId('sectionId')), c.schedulableOfferings);
router.get('/grid', requirePermission(...VIEW, 'admin.makeup.schedule', 'dept.makeup.review'), validate(query('offeringId').isMongoId().withMessage('must be a valid id'), query('weekOf').optional({ values: 'falsy' }).isISO8601().withMessage('must be a date')), c.grid);
// A slot key, or CUSTOM with a start time and a duration (the office's own time); the controller checks the two agree.
const HHMM = /^([01]?\d|2[0-3]):[0-5]\d$/;
const scheduleRules = [intIn('day', 0, 6, { optional: true }), str('slotKey', 8), id('roomId'),
  body('startTime').optional({ values: 'falsy' }).matches(HHMM).withMessage('must be HH:MM'), body('duration').optional({ values: 'falsy' }).isInt({ min: 60, max: 300 }).withMessage('must be 60 to 300 minutes'), body('publish').optional().isBoolean().withMessage('must be true or false')];
router.get('/check-time', requirePermission(...VIEW), validate(
  query('offeringId').isMongoId().withMessage('must be a valid id'), query('day').isInt({ min: 0, max: 6 }).withMessage('must be 0-6'),
  query('startTime').matches(HHMM).withMessage('must be HH:MM'), query('duration').isInt({ min: 60, max: 300 }).withMessage('must be 60 to 300 minutes'),
), c.checkTime);
router.post('/publish', requirePermission('admin.timetable.manage'), validate(id('semesterId'), id('sectionId'), id('programId')), c.publishSchedule);
// Places every unscheduled class of a term (or one section) in a clash-free slot and a room that seats it (as drafts).
router.post('/auto-schedule', requirePermission('admin.timetable.manage'), validate(body('semesterId').isMongoId().withMessage('must be a valid id'), id('sectionId'), id('programId')), c.autoSchedule);
// Program timetable sheet: every semester of one degree in the term, laid out like the printed timetable.
router.get('/sheet', requirePermission(...VIEW), validate(query('programId').isMongoId().withMessage('must be a valid id'), optId('semesterId')), c.programSheet);
router.get('/sheet/pdf', requirePermission(...VIEW), validate(
  query('programId').isMongoId().withMessage('must be a valid id'), optId('semesterId'),
  query('semesters').optional().isString().matches(/^(all|\d{1,2}(,\d{1,2}){0,19})$/).withMessage('must be "all" or semester numbers such as 1,3'),
  oneOf('layout', ['pages', 'one'], { optional: true, location: query }),
), c.programSheetPdf);
// Auto-generate: merges same-course classes of the same teacher, then places every unscheduled class as drafts.
router.post('/auto-generate', requirePermission('admin.timetable.manage'), validate(body('semesterId').isMongoId().withMessage('must be a valid id'), id('programId')), c.autoGenerate);
// Autopilot: open empty program semesters, assign teachers, generate — each step also needs its own right.
router.post('/autopilot', requirePermission('admin.timetable.manage'), validate(
  body(['semesterId', 'programId']).isMongoId().withMessage('must be a valid id'),
  body('openSemesters').optional().isArray({ max: 20 }).withMessage('must be a list of up to 20 semester numbers'),
  body('openSemesters.*').isInt({ min: 1, max: 20 }).withMessage('must be a semester number 1–20').toInt(),
  body(['assignTeachers', 'generate']).optional().isBoolean({ strict: true }).withMessage('must be true or false'),
), c.autopilot);
// Accepts a merge suggestion (same course, different teachers): the chosen teacher takes every section, then one merged class.
router.post('/merge-suggestion', requirePermission('admin.timetable.manage'), requirePermission('admin.merged.manage'), requirePermission('admin.allocation.manage'), validate(
  body('offeringIds').isArray({ min: 2, max: 20 }).withMessage('must be a list of 2–20 offerings'), body('offeringIds.*').isMongoId().withMessage('must be a valid id'),
  body('teacherId').isMongoId().withMessage('must be a valid id'),
), c.mergeSuggestion);
router.post('/schedule', requirePermission('admin.timetable.manage'), validate(
  body('offeringId').isMongoId().withMessage('must be a valid id'), intIn('day', 0, 6), body('slotKey').isString().notEmpty().withMessage('is required'),
  body('roomId').isMongoId().withMessage('must be a valid id'), ...scheduleRules,
), c.createSchedule);
router.patch('/schedule/:id', requirePermission('admin.timetable.manage'), validate(idParam(), ...scheduleRules), c.updateSchedule);
router.delete('/schedule/:id', requirePermission('admin.timetable.manage'), validate(idParam()), c.deleteSchedule);

module.exports = router;
