/**
 * /api/admin-agent — the admin AI assistant (see controllers/adminAgentController.js).
 * Signed-in users only; each handler checks the role and permissions itself, because the read tools are open to
 * everyone for their own data while the write tools, schedules, Connected Apps and audit log are admin-only.
 */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const c = require('../controllers/adminAgentController');
const { requireActiveAdmin } = require('../middleware/requirePermission');

router.use(requireAuth);

router.get('/tools', c.listTools);
router.post('/tools/:name', c.runTool);

router.get('/proposals/:id', requireActiveAdmin, c.getProposal);
router.post('/proposals/:id/confirm', requireActiveAdmin, c.confirmProposal);
router.post('/proposals/:id/cancel', requireActiveAdmin, c.cancelProposal);

router.get('/audit', requireActiveAdmin, c.listAudit);

router.get('/schedules', requireActiveAdmin, c.listAllSchedules);
router.post('/schedules', requireActiveAdmin, c.changeSchedule);
router.patch('/schedules/:id', requireActiveAdmin, c.changeSchedule);

router.get('/connected-apps/catalog', requireActiveAdmin, c.composioCatalog);
router.post('/connected-apps/:toolkit/test', requireActiveAdmin, c.testConnectedApp);

module.exports = router;
