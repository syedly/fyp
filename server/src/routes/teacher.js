const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { plainQuery } = require('../middleware/fieldRules');
const { getTeacherProfile, getDashboardExtras, listTimetable } = require('../controllers/teacherToolsController');
const { cacheGet } = require('../services/responseCache');

router.use(requireAuth, requireRole('Teacher'), plainQuery);

// Read on every teacher page by the layout: reused for 60 s, cleared by any write.
router.get('/me', cacheGet(), getTeacherProfile);
router.get('/dashboard-extras', cacheGet(), getDashboardExtras);

router.get('/timetable', listTimetable);

module.exports = router;
