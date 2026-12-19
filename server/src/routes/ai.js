const router = require('express').Router();
const multer = require('multer');
const requireAuth = require('../middleware/auth');
const { validate, body, oneOf, param } = require('../middleware/validate');
const {
  getProfile,
  updateProfile,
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
  oneOf('provider', ['gemini', 'openrouter'], { optional: true }),
  body('model').optional().isString().withMessage('must be text').bail().trim()
    .isLength({ min: 2, max: 120 }).withMessage('must be 2–120 characters')
    .matches(/^[A-Za-z0-9._:/-]+$/).withMessage('contains invalid characters'),
  oneOf('effort', ['minimal', 'low', 'medium', 'high'], { optional: true }),
), updateProfile);
router.put('/profile/openrouter-key', requireAuth, validate(
  body('apiKey').isString().withMessage('is required').bail().trim()
    .isLength({ min: 20, max: 512 }).withMessage('must be 20–512 characters')
    .matches(/^[A-Za-z0-9._-]+$/).withMessage('contains invalid characters'),
), saveOpenRouterKey);
router.delete('/profile/openrouter-key', requireAuth, removeOpenRouterKey);
router.get('/chat/options', requireAuth, chatOptions);
router.post('/chat', requireAuth, chatUpload.array('attachments', 5), proxyChat);
router.get('/memories', requireAuth, listMemories);
router.delete('/memories', requireAuth, deleteAllMemories);
router.delete('/memories/:memoryId', requireAuth, validate(param('memoryId').isLength({ min: 1, max: 200 })), deleteMemory);

module.exports = router;
