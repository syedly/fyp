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
