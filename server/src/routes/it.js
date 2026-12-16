/** IT support tickets (UMS Phase 6). Mounted at /api/it. Account resets use /api/academic/users/:id/reset-password (it.accounts.reset). */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const { requirePermission } = require('../middleware/requirePermission');
const { plainQuery } = require('../middleware/fieldRules');
const { validate, body, query, idParam, text, oneOf } = require('../middleware/validate');
const { TICKET_CATEGORIES } = require('../models/SupportTicket');
const it = require('../controllers/itController');

router.use(requireAuth, plainQuery);
const STATUSES = ['Open', 'InProgress', 'Resolved', 'Closed'];
const PRIORITIES = ['Low', 'Normal', 'High', 'Urgent'];

router.post('/tickets', validate(oneOf('category', TICKET_CATEGORIES), oneOf('priority', PRIORITIES, { optional: true }), text('subject', { max: 200 }), text('description', { max: 5000 })), it.create);
router.get('/tickets/mine', it.mine);
router.get('/tickets', requirePermission('it.tickets.view', 'it.tickets.manage'), validate(oneOf('status', STATUSES, { optional: true, location: query }), oneOf('priority', PRIORITIES, { optional: true, location: query }), oneOf('category', TICKET_CATEGORIES, { optional: true, location: query }), oneOf('assigned', ['me'], { optional: true, location: query })), it.list);
router.get('/tickets/:id', validate(idParam()), it.getOne);
router.post('/tickets/:id/comments', validate(idParam(), text('body', { max: 5000 }), body('internal').optional().isBoolean().toBoolean()), it.comment);
router.patch('/tickets/:id', validate(idParam(), oneOf('status', STATUSES, { optional: true }), oneOf('priority', PRIORITIES, { optional: true }), body('assignedTo').optional({ values: 'null' }).custom((v) => v === '' || /^[a-f\d]{24}$/i.test(v)).withMessage('must be a valid id'), text('note', { min: 0, max: 1000, optional: true })), it.update);

module.exports = router;
