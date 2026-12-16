/** Reports with CSV / PDF export (UMS Phase 6). Mounted at /api/reports. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const { requirePermission } = require('../middleware/requirePermission');
const { plainQuery } = require('../middleware/fieldRules');
const { validate, query, idParam, oneOf } = require('../middleware/validate');
const r = require('../controllers/reportController');

router.use(requireAuth, plainQuery, requirePermission('admin.reports.view', 'dept.reports.view', 'finance.reports.view'));
const format = oneOf('format', ['json', 'csv', 'xlsx', 'pdf'], { optional: true, location: query });

router.get('/filters', r.filters);
router.get('/departments', validate(format), r.departments);
router.get('/teachers', validate(format), r.teachers);
router.get('/students', validate(format, query('departmentId').optional().isMongoId(), query('programId').optional().isMongoId()), r.students);
router.get('/students/:id', validate(idParam()), r.studentDetail);

module.exports = router;
