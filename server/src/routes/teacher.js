const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { plainQuery } = require('../middleware/fieldRules');
const { getTeacherProfile, getDashboardExtras, listTimetable } = require('../controllers/teacherToolsController');

router.use(requireAuth, requireRole('Teacher'), plainQuery);

router.get('/me', getTeacherProfile);
router.get('/dashboard-extras', getDashboardExtras);

router.get('/timetable', listTimetable);

module.exports = router;
