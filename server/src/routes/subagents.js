const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const { validate, body, param } = require('../middleware/validate');
const controller = require('../controllers/subAgentController');
const { STEP_KINDS, SUBAGENT_STATUSES } = require('../models/SubAgentRun');

const text = (field, max) => body(field).isString().withMessage('must be text').bail()
  .trim().isLength({ min: 1, max }).withMessage(`must be 1–${max} characters`);

const createRules = [
  text('title', 120),
  text('role', 60),
  text('instruction', 4000),
  body('threadId').optional({ values: 'null' }).isMongoId().withMessage('must be a valid chat thread id'),
  body('messageId').optional().isString().withMessage('must be text').bail()
    .isLength({ max: 64 }).withMessage('must be at most 64 characters'),
  body('pinnedArtifactIds').optional().isArray({ max: 5 }).withMessage('must contain at most 5 Workspace items'),
  body('pinnedArtifactIds.*').isMongoId().withMessage('must be a valid Workspace item id'),
];

const updateRules = [
  param('id').isMongoId().withMessage('must be a valid id'),
  body('status').optional().isIn(SUBAGENT_STATUSES).withMessage(`must be one of: ${SUBAGENT_STATUSES.join(', ')}`),
  body('steps').optional().isArray({ max: 20 }).withMessage('must contain at most 20 steps'),
  body('steps.*.kind').isIn(STEP_KINDS).withMessage(`must be one of: ${STEP_KINDS.join(', ')}`),
  text('steps.*.text', 4000),
  body('resultSummary').optional().isString().withMessage('must be text').bail()
    .isLength({ max: 20000 }).withMessage('must be at most 20000 characters'),
  body('artifactIds').optional().isArray({ max: 10 }).withMessage('must contain at most 10 Workspace items'),
  body('artifactIds.*').isMongoId().withMessage('must be a valid Workspace item id'),
  body('error').optional().isString().withMessage('must be text').bail()
    .isLength({ max: 500 }).withMessage('must be at most 500 characters'),
];

router.use(requireAuth);
router.post('/', validate(createRules), controller.createRun);
router.get('/:id', validate(param('id').isMongoId().withMessage('must be a valid id')), controller.getRun);
router.patch('/:id', validate(updateRules), controller.updateRun);

// Mounted at /api/chat-threads: a chat's sub-agents.
const threadRouter = require('express').Router();
threadRouter.get(
  '/:threadId/subagents',
  requireAuth,
  validate(param('threadId').isMongoId().withMessage('must be a valid chat thread id')),
  controller.listThreadRuns,
);

module.exports = router;
module.exports.threadRouter = threadRouter;
