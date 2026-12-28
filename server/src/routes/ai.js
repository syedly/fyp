const router = require('express').Router();
const multer = require('multer');
const requireAuth = require('../middleware/auth');
const { validate, body, oneOf, param } = require('../middleware/validate');
const {
  getProfile,
  updateProfile,
  saveProviderKey,
  removeProviderKey,
  saveOpenRouterKey,
  removeOpenRouterKey,
  proxyChat,
  chatOptions,
  listMemories,
  deleteMemory,
  deleteAllMemories,
} = require('../controllers/aiController');
const {
  listThreads,
  createThread,
  getThread,
  appendMessage,
  compactThread,
  renameThread,
  deleteThread,
  deleteAllThreads,
} = require('../controllers/chatThreadController');
const { sendEmailDraft } = require('../controllers/emailController');
const { emailDraft } = require('../services/emailDrafts');
const { isGeneratedImageUrl } = require('../services/mediaStorage');

const chatUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 5 },
  fileFilter: (req, file, cb) => {
    const ext = (file.originalname.split('.').pop() || '').toLowerCase();
    const allowed = ['pdf', 'txt', 'md', 'csv', 'json', 'docx', 'pptx', 'png', 'jpg', 'jpeg', 'webp', 'gif'];
    if (allowed.includes(ext)) return cb(null, true);
    const err = new Error('Attach a PDF, text, CSV, DOCX, PPTX, or common image file.');
    err.status = 400;
    err.code = 'VALIDATION_ERROR';
    cb(err);
  },
});

// Workspace items pinned with "@": ownership is checked when they are stored.
const pinnedRules = [
  body('pinnedArtifactIds').optional().isArray({ max: 5 }).withMessage('must contain at most 5 Workspace items'),
  body('pinnedArtifactIds.*').isMongoId().withMessage('must be a valid Workspace item id'),
];
const threadCreateRules = [
  body('message').isString().withMessage('must be text').bail().trim()
    .isLength({ min: 1, max: 4000 }).withMessage('must be 1–4000 characters'),
  body('attachmentNames').optional().isArray({ max: 5 }).withMessage('must contain at most 5 filenames'),
  body('attachmentNames.*').optional().isString().withMessage('must be text').bail()
    .isLength({ max: 255 }).withMessage('must be at most 255 characters'),
  ...pinnedRules,
];
const threadMessageRules = [
  ...pinnedRules,
  body('role').isIn(['user', 'assistant']).withMessage('must be user or assistant'),
  body('text').isString().withMessage('must be text').bail().trim()
    .isLength({ min: 1, max: 30000 }).withMessage('must be 1–30000 characters'),
  body('thinking').optional().isString().withMessage('must be text').bail()
    .isLength({ max: 30000 }).withMessage('must be at most 30000 characters'),
  body('thinkingStatus').optional().isIn(['available', 'unavailable']).withMessage('must be a valid summary status'),
  body('provider').optional().isIn(['gemini', 'openai', 'anthropic', 'openrouter', 'custom']).withMessage('must be a valid provider'),
  body('attachmentNames').optional().isArray({ max: 5 }).withMessage('must contain at most 5 filenames'),
  body('attachmentNames.*').optional().isString().withMessage('must be text').bail()
    .isLength({ max: 255 }).withMessage('must be at most 255 characters'),
  body('sources').optional().isArray({ max: 10 }).withMessage('must contain at most 10 sources'),
  body('sources.*.title').optional().isString().withMessage('must be text').bail()
    .isLength({ max: 200 }).withMessage('must be at most 200 characters'),
  body('sources.*.url').optional().isString().withMessage('must be text').bail()
    .isLength({ max: 2000 }).withMessage('must be at most 2000 characters')
    .isURL({ protocols: ['http', 'https'], require_protocol: true }).withMessage('must be an HTTP(S) URL'),
  body('warnings').optional().isArray({ max: 10 }).withMessage('must contain at most 10 warnings'),
  body('warnings.*').optional().isString().withMessage('must be text').bail()
    .isLength({ max: 1000 }).withMessage('must be at most 1000 characters'),
  // A Cloudinary secure_url, or /uploads/generated/... for an image kept on this server.
  body('imageUrl').optional().isString().withMessage('must be text').bail()
    .custom(isGeneratedImageUrl).withMessage('must be a generated image URL'),
  // An empty caption is left out rather than refusing the whole reply (and with it the image).
  body('imageCaption').optional({ values: 'falsy' }).isString().withMessage('must be text').bail()
    .trim().isLength({ max: 300 }).withMessage('must be at most 300 characters'),
  body('artifacts').optional().isArray({ max: 5 }).withMessage('must contain at most 5 Workspace items'),
  body('artifacts.*.id').exists().withMessage('is required').bail()
    .isMongoId().withMessage('must be a valid Workspace item id'),
  body('artifacts.*.title').exists().withMessage('is required').bail()
    .isString().withMessage('must be text').bail()
    .trim().isLength({ min: 1, max: 160 }).withMessage('must be 1–160 characters'),
  body('artifacts.*.type').exists().withMessage('is required').bail()
    .isIn(['note', 'quiz', 'diagram', 'summary', 'code', 'file']).withMessage('must be a valid Workspace item type'),
  body('artifacts.*.version').exists().withMessage('is required').bail()
    .isInt({ min: 1 }).withMessage('must be a version number').toInt(),
  body('artifacts.*.action').optional().isIn(['created', 'updated']).withMessage('must be created or updated'),
  body('subagents').optional().isArray({ max: 6 }).withMessage('must contain at most 6 sub-agents'),
  body('subagents.*.id').isMongoId().withMessage('must be a valid sub-agent id'),
  body('emailDraft').optional().custom((value) => Boolean(emailDraft(value)))
    .withMessage('must have 1–10 valid recipients, a subject of at most 250 characters, and a message'),
  body('contextUsage').optional().isObject().withMessage('must be a context usage object'),
  body('contextUsage.usedTokens').optional().isInt({ min: 0 }).withMessage('must be a non-negative token count').toInt(),
  body('contextUsage.maxTokens').optional().isInt({ min: 1, max: 400000 }).withMessage('must be between 1 and 400000').toInt(),
  body('contextUsage.percentage').optional().isFloat({ min: 0, max: 1000 }).withMessage('must be a valid percentage').toFloat(),
  body('contextUsage.compacted').optional().isBoolean().withMessage('must be a boolean').toBoolean(),
  body('contextUsage.compacting').optional().isBoolean().withMessage('must be a boolean').toBoolean(),
  body('contextUsage.summaryTokens').optional().isInt({ min: 0 }).withMessage('must be a non-negative token count').toInt(),
  body('contextUsage.recentMessagesTokens').optional().isInt({ min: 0 }).withMessage('must be a non-negative token count').toInt(),
  body('contextUsage.systemAndMemoryTokens').optional().isInt({ min: 0 }).withMessage('must be a non-negative token count').toInt(),
  body('contextUsage.recentMessageCount').optional().isInt({ min: 0, max: 11 }).withMessage('must be between 0 and 11').toInt(),
  body('contextUsage.summarizedUpTo').optional().isInt({ min: -1 }).withMessage('must be an integer').toInt(),
  body('quizCreated').optional().isObject().withMessage('must be a quiz card'),
  body('quizCreated.id').optional().isMongoId().withMessage('must be a valid quiz id'),
  body('quizCreated.title').optional().isString().withMessage('must be text').bail()
    .isLength({ min: 1, max: 200 }).withMessage('must be 1–200 characters'),
  body('quizCreated.questionCount').optional().isInt({ min: 1, max: 20 }).withMessage('must be between 1 and 20').toInt(),
  body('quizCreated.mode').optional().isIn(['teacher-led', 'peer-to-peer']).withMessage('must be a valid quiz mode'),
  body('quizCreated.path').optional().isString().withMessage('must be text').bail()
    .matches(/^\/quiz\/[a-f0-9]{24}\/(?:manage|take)$/i).withMessage('must be a valid quiz path'),
  body('quizCreated.accessCode').optional({ nullable: true }).isString().withMessage('must be text').bail()
    .matches(/^\d{6}$/).withMessage('must be a 6-digit access code'),
];

router.get('/threads', requireAuth, listThreads);
router.post('/threads', requireAuth, validate(threadCreateRules), createThread);
router.get('/threads/:threadId', requireAuth, validate(param('threadId').isMongoId()), getThread);
router.patch('/threads/:threadId', requireAuth, validate(
  param('threadId').isMongoId(),
  body('title').isString().withMessage('must be text').bail().trim()
    .isLength({ min: 1, max: 80 }).withMessage('must be 1–80 characters'),
), renameThread);
router.delete('/threads', requireAuth, deleteAllThreads);
router.delete('/threads/:threadId', requireAuth, validate(param('threadId').isMongoId()), deleteThread);
router.post('/threads/:threadId/messages', requireAuth, validate(
  param('threadId').isMongoId(),
  ...threadMessageRules,
), appendMessage);
router.post('/threads/:threadId/compact', requireAuth, validate(
  param('threadId').isMongoId(),
), compactThread);
// The user clicked Send on an email the assistant drafted (the body is the reviewed draft).
router.post('/threads/:threadId/messages/:messageIndex/email', requireAuth, validate(
  param('threadId').isMongoId().withMessage('must be a valid chat thread id'),
  param('messageIndex').isInt({ min: 0, max: 199 }).withMessage('must be a chat message position'),
  body().custom((value) => Boolean(emailDraft(value)))
    .withMessage('must have 1–10 valid recipients, a subject of at most 250 characters, and a message'),
), sendEmailDraft);
router.get('/profile', requireAuth, getProfile);
router.patch('/profile', requireAuth, validate(
  oneOf('provider', ['gemini', 'openai', 'anthropic', 'openrouter', 'custom'], { optional: true }),
  body('model').optional().isString().withMessage('must be text').bail().trim()
    .isLength({ min: 2, max: 120 }).withMessage('must be 2–120 characters')
    .matches(/^[A-Za-z0-9._:/-]+$/).withMessage('contains invalid characters'),
  body('customBaseUrl').optional().isString().withMessage('must be text').bail()
    .isLength({ max: 500 }).withMessage('must be at most 500 characters')
    .custom((value) => {
      if (!value) return true;
      try {
        const url = new URL(value);
        return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password
          && (!url.port || url.port === '443') && !url.search && !url.hash;
      } catch {
        return false;
      }
    }).withMessage('must be a public HTTPS API base URL without credentials'),
  oneOf('effort', ['minimal', 'low', 'medium', 'high'], { optional: true }),
), updateProfile);
router.put('/profile/keys/:provider', requireAuth, validate(
  param('provider').isIn(['gemini', 'openai', 'anthropic', 'openrouter', 'custom']),
  body('apiKey').isString().withMessage('is required').bail().trim()
    .isLength({ min: 8, max: 2048 }).withMessage('must be 8–2048 characters')
    .matches(/^[^\s\u0000-\u001f\u007f]+$/).withMessage('must not contain whitespace or control characters'),
), saveProviderKey);
router.delete('/profile/keys/:provider', requireAuth, validate(
  param('provider').isIn(['gemini', 'openai', 'anthropic', 'openrouter', 'custom']),
), removeProviderKey);
router.put('/profile/openrouter-key', requireAuth, validate(
  body('apiKey').isString().withMessage('is required').bail().trim()
    .isLength({ min: 8, max: 2048 }).withMessage('must be 8–2048 characters')
    .matches(/^[^\s\u0000-\u001f\u007f]+$/).withMessage('must not contain whitespace or control characters'),
), saveOpenRouterKey);
router.delete('/profile/openrouter-key', requireAuth, removeOpenRouterKey);
router.get('/chat/options', requireAuth, chatOptions);
router.post('/chat', requireAuth, chatUpload.array('attachments', 5), proxyChat);
router.get('/memories', requireAuth, listMemories);
router.delete('/memories', requireAuth, deleteAllMemories);
router.delete('/memories/:memoryId', requireAuth, validate(param('memoryId').isLength({ min: 1, max: 200 })), deleteMemory);

module.exports = router;
