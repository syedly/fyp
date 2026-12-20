const router = require('express').Router();
const multer = require('multer');
const requireAuth = require('../middleware/auth');
const { validate, body, param, query } = require('../middleware/validate');
const controller = require('../controllers/artifactController');
const {
  ARTIFACT_SOURCES,
  ARTIFACT_TYPES,
  MAX_ARTIFACT_CONTENT_CHARS,
} = require('../models/Artifact');
const { isStoredFileUrl } = require('../services/mediaStorage');

// The type is checked from the file's bytes in the controller; this only bounds the request.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 1, fields: 5 },
  defParamCharset: 'utf8',
});

const SAVED_TYPES = ARTIFACT_TYPES.filter((type) => type !== 'file');
const listOf = (allowed) => (value) => (
  typeof value === 'string' && value.split(',').every((item) => allowed.includes(item.trim()))
);
const idParam = param('id').isMongoId().withMessage('must be a valid id');
const titleRule = (chain) => chain.isString().withMessage('must be text').bail()
  .trim().isLength({ min: 1, max: 160 }).withMessage('must be 1–160 characters');
const contentRule = (field) => body(field).optional().isString().withMessage('must be text').bail()
  .isLength({ max: MAX_ARTIFACT_CONTENT_CHARS })
  .withMessage(`must be at most ${MAX_ARTIFACT_CONTENT_CHARS} characters`);
const tagRules = [
  body('tags').optional().isArray({ max: 10 }).withMessage('must contain at most 10 tags'),
  body('tags.*').isString().withMessage('must be text').bail()
    .trim().isLength({ min: 1, max: 40 }).withMessage('must be 1–40 characters'),
];
const fileUrlRule = (chain) => chain.isString().withMessage('must be text').bail()
  .custom(isStoredFileUrl).withMessage('must be a Workspace file or generated image URL');

const listRules = [
  query('type').optional().custom(listOf(ARTIFACT_TYPES))
    .withMessage(`must be one or more of: ${ARTIFACT_TYPES.join(', ')}`),
  query('source').optional().custom(listOf(ARTIFACT_SOURCES))
    .withMessage(`must be one or more of: ${ARTIFACT_SOURCES.join(', ')}`),
  query('threadId').optional().isMongoId().withMessage('must be a valid chat thread id'),
  query('ids').optional().custom((value) => (
    typeof value === 'string'
    && value.split(',').length <= 20
    && value.split(',').every((id) => /^[a-f0-9]{24}$/i.test(id.trim()))
  )).withMessage('must be up to 20 comma-separated Workspace item ids'),
  query('q').optional().isString().withMessage('must be text').bail()
    .isLength({ max: 200 }).withMessage('must be at most 200 characters'),
  query('scope').optional().isIn(['own', 'shared', 'all']).withMessage('must be own, shared, or all'),
];

const shareRules = [
  idParam,
  body('email').isString().withMessage('must be text').bail()
    .trim().isEmail().withMessage('must be an email address').bail()
    .isLength({ max: 254 }).withMessage('must be at most 254 characters'),
  body('permission').optional().isIn(['view', 'edit']).withMessage('must be view or edit'),
];

const createRules = [
  body('type').isIn(SAVED_TYPES).withMessage(`must be one of: ${SAVED_TYPES.join(', ')}`),
  titleRule(body('title')),
  contentRule('content'),
  ...tagRules,
  fileUrlRule(body('fileUrl').optional({ values: 'falsy' })),
  body('threadId').optional({ values: 'null' }).isMongoId().withMessage('must be a valid chat thread id'),
  body('scheduleId').optional({ values: 'null' }).isMongoId().withMessage('must be a valid schedule id'),
  body('messageIndex').optional().isInt({ min: 0, max: 199 }).withMessage('must be a chat message position').toInt(),
];

const uploadRules = [
  titleRule(body('title').optional({ values: 'falsy' })),
  // "ai": a file the assistant created in chat (with its chat and the Markdown it was made from).
  body('source').optional().isIn(['upload', 'ai']).withMessage('must be upload or ai'),
  body('threadId').optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid chat thread id'),
  contentRule('content'),
  body('tags').optional().isString().withMessage('must be comma-separated text').bail()
    .isLength({ max: 500 }).withMessage('must be at most 500 characters'),
];

const updateRules = [
  idParam,
  titleRule(body('title').optional()),
  contentRule('content'),
  body('appendContent').optional().isString().withMessage('must be text').bail()
    .trim().isLength({ min: 1, max: MAX_ARTIFACT_CONTENT_CHARS })
    .withMessage(`must be 1–${MAX_ARTIFACT_CONTENT_CHARS} characters`),
  ...tagRules,
  fileUrlRule(body('fileUrl').optional()),
  body('expectedVersion').optional().isInt({ min: 1 }).withMessage('must be a version number').toInt(),
];

router.use(requireAuth);
router.get('/', validate(listRules), controller.listArtifacts);
router.post('/', validate(createRules), controller.createArtifact);
router.post('/upload', upload.single('file'), validate(uploadRules), controller.uploadArtifact);
router.get('/:id', validate(idParam), controller.getArtifact);
router.patch('/:id', validate(updateRules), controller.updateArtifact);
router.delete('/:id', validate(idParam), controller.deleteArtifact);
router.post('/:id/share', validate(shareRules), controller.shareArtifact);
router.delete('/:id/share/:userId', validate(
  idParam,
  param('userId').isMongoId().withMessage('must be a valid user id'),
), controller.unshareArtifact);

module.exports = router;
