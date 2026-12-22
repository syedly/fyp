/** Role dashboards (UMS Phase 7). Mounted at /api/dashboard. Each role reads only its own dashboard. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { plainQuery } = require('../middleware/fieldRules');
const { validate, idParam, httpUrl } = require('../middleware/validate');
const d = require('../controllers/dashboardController');

router.use(requireAuth, plainQuery);
router.get('/student', requireRole('Student'), d.student);
router.get('/student/courses/:offeringId', requireRole('Student'), validate(idParam('offeringId')), d.studentCourse);
router.get('/teacher', requireRole('Teacher'), d.teacher);
router.get('/admin', requirePermission(), d.admin);
// Teacher sets (or clears with an empty url) the online class link of their own offering.
router.patch('/teacher/offerings/:id/online-class', requireRole('Teacher'), validate(idParam(), httpUrl('url')), d.setOnlineClass);

module.exports = router;
