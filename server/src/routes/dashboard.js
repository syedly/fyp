/** Role dashboards (UMS Phase 7). Mounted at /api/dashboard. Each role reads only its own dashboard. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { plainQuery } = require('../middleware/fieldRules');
const { validate, idParam, httpUrl } = require('../middleware/validate');
const d = require('../controllers/dashboardController');
const { cacheGet } = require('../services/responseCache');

router.use(requireAuth, plainQuery);
// Heavy read-only pages: a per-user copy is reused for 60 s and cleared by any write (services/responseCache).
router.get('/student', requireRole('Student'), cacheGet(), d.student);
router.get('/student/courses/:offeringId', requireRole('Student'), validate(idParam('offeringId')), d.studentCourse);
router.get('/teacher', requireRole('Teacher'), cacheGet(), d.teacher);
router.get('/admin', requirePermission(), cacheGet(), d.admin);
// Teacher sets (or clears with an empty url) the online class link of their own offering.
router.patch('/teacher/offerings/:id/online-class', requireRole('Teacher'), validate(idParam(), httpUrl('url')), d.setOnlineClass);

module.exports = router;
