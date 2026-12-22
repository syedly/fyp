const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requirePermission = require('../middleware/requirePermission');
const { validate, query } = require('../middleware/validate');
const { listAuditLogs, exportAuditLogs } = require('../controllers/auditController');

const filters = [
  query('actorId').optional().isMongoId().withMessage('must be a valid id'),
  query(['action', 'resource', 'search', 'ip']).optional().isString().bail().isLength({ max: 120 }).withMessage('is too long'),
  query('role').optional().isIn(['Admin', 'Teacher', 'Student']).withMessage('must be Admin, Teacher or Student'),
  query('outcome').optional().isIn(['success', 'failed']).withMessage('must be success or failed'),
  query(['from', 'to']).optional().isISO8601().withMessage('must be a date (YYYY-MM-DD)'),
];

router.use(requireAuth, requirePermission('audit.logs.view'));

router.get('/', validate(
  ...filters,
  query('page').optional().isInt({ min: 1, max: 100000 }).withMessage('must be a positive number').toInt(),
  query('limit').optional().isInt({ min: 1, max: 200 }).withMessage('must be 1–200').toInt(),
), listAuditLogs);
router.get('/export', validate(...filters), exportAuditLogs);

module.exports = router;
