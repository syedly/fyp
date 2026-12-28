const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { aiLimiter } = require('../middleware/rateLimiter');
const { requireAi } = require('../services/aiPolicy');
const multer = require('multer');
const { cacheGet } = require('../services/responseCache');
const { validate, body, idParam, optionalId, text, oneOf, intIn } = require('../middleware/validate');
const {
  generateQuizFromAI, createQuizFromAssistant, createQuizManual, getQuiz, joinQuiz, shareQuiz, submitQuiz, getResults, goLive, endQuiz, updateQuiz, approveQuiz,
  listMyQuizzes, listSharedWithMe,
} = require('../controllers/quizController');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const isPdf = file.mimetype === 'application/pdf' || /\.pdf$/i.test(file.originalname || '');
    if (isPdf) return cb(null, true);
    const err = new Error('Only PDF files can be uploaded');
    err.status = 400;
    err.code = 'VALIDATION_ERROR';
    cb(err);
  },
});

// Shapes only; the controllers check the source-specific input and the deeper rules (question structure, answers).
const generateRules = [
  oneOf('sourceType', ['pdf', 'url', 'youtube', 'prompt']),
  oneOf('difficulty', ['easy', 'medium', 'hard'], { optional: true }),
  intIn('numQuestions', 1, 20, { optional: true }),
  optionalId('courseId'),
  body('url').optional().isString().withMessage('must be text').bail().isLength({ max: 2000 }).withMessage('is too long'),
  body('youtubeUrl').optional().isString().withMessage('must be text').bail().isLength({ max: 500 }).withMessage('is too long'),
  body('prompt').optional().isString().withMessage('must be text').bail().isLength({ max: 2000 }).withMessage('must be at most 2000 characters'),
];
const assistantRules = [
  text('topic', { min: 3, max: 2000 }),
  intIn('numQuestions', 1, 20),
  oneOf('difficulty', ['easy', 'medium', 'hard'], { optional: true }),
];
const manualRules = [
  text('title', { max: 200 }),
  optionalId('courseId'),
  body('questions').isArray({ min: 1, max: 100 }).withMessage('must be a list of 1–100 questions'),
];
// The chat assistant's create_quiz skill: a topic and a question count, nothing else.
const shareRules = [
  idParam(),
  body('emails').isArray({ min: 1, max: 50 }).withMessage('must be a list of 1–50 email addresses'),
  body('emails.*').isString().withMessage('must be text').bail().isLength({ max: 254 }).withMessage('is too long'),
];
const submitRules = [
  idParam(),
  body('answers').isArray({ max: 200 }).withMessage('must be a list'),
  body('blurEventCount').optional().isInt({ min: 0, max: 10000 }).withMessage('must be a whole number').toInt(),
  body('autoSubmitted').optional().isBoolean({ strict: true }).withMessage('must be true or false'),
  body('durationSeconds').optional().isInt().withMessage('must be a whole number of seconds').toInt(), // clamped in the controller
];

// Spec v2 Phase 13: the Super Admin's AI settings decide who may generate (teachers: quiz, students: practice).
router.post('/generate', requireAuth, requireAi('quiz', 'practice'), aiLimiter, upload.single('pdfFile'), validate(generateRules), generateQuizFromAI);
// Restored after the UMS merge dropped it: without it every create_quiz call from the chat assistant got a 404.
router.post('/assistant', requireAuth, requireAi('quiz', 'practice'), aiLimiter, validate(assistantRules), createQuizFromAssistant);
router.post('/', requireAuth, requireRole('Teacher'), validate(manualRules), createQuizManual);
router.get('/mine', requireAuth, cacheGet(), listMyQuizzes);
router.get('/shared-with-me', requireAuth, listSharedWithMe);
router.get('/:id', requireAuth, validate(idParam()), getQuiz);
router.post('/join', requireAuth, requireRole('Student'),
  validate(body('accessCode').isString().withMessage('is required').bail().trim().matches(/^\d{6}$/).withMessage('must be the 6-digit code')),
  joinQuiz);
router.post('/:id/share', requireAuth, validate(shareRules), shareQuiz);
router.post('/:id/submit', requireAuth, requireRole('Student'), validate(submitRules), submitQuiz);
router.get('/:id/results', requireAuth, validate(idParam()), getResults); // creator or course owner (controller)
router.patch('/:id', requireAuth, requireRole('Teacher'), validate(idParam(), body('title').optional().isString().isLength({ max: 200 }), body('questions').optional().isArray({ min: 1, max: 50 })), updateQuiz);
router.post('/:id/approve', requireAuth, requireRole('Teacher'), validate(idParam()), approveQuiz);
router.post('/:id/go-live', requireAuth, requireRole('Teacher'), validate(idParam()), goLive);
router.post('/:id/end', requireAuth, requireRole('Teacher'), validate(idParam()), endQuiz);

module.exports = router;
