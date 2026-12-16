/** Syllabus progress per course offering (spec v2 Phase 9). Mounted at /api/syllabus. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { validate, body, query, param, idParam, oneOf } = require('../middleware/validate');
const { plainQuery } = require('../middleware/fieldRules');
const c = require('../controllers/syllabusController');

const optId = (f) => query(f).optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id');
router.use(requireAuth, plainQuery);
router.get('/my', requireRole('Teacher', 'Student'), c.mySyllabus);
router.get('/progress', requirePermission('admin.syllabus.view', 'admin.syllabus.manage', 'admin.makeup.view', 'dept.syllabus.view'), validate(optId('semesterId'), optId('departmentId'), optId('teacherId')), c.progressReport);
router.get('/offerings/:id', validate(idParam()), c.offeringSyllabus);
router.patch('/offerings/:id/topics/:topicId', requireRole('Teacher'), validate(
  idParam(), param('topicId').isMongoId().withMessage('must be a valid id'), oneOf('status', ['Not Started', 'In Progress', 'Completed']),
  body('makeupSessionId').optional({ values: 'falsy' }).isMongoId(),
), c.setTopicStatus);

module.exports = router;
