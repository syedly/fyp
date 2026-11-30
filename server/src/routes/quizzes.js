const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { aiLimiter } = require('../middleware/rateLimiter');
const multer = require('multer');
const { generateQuizFromAI, createQuizManual, getQuiz, joinQuiz, shareQuiz, submitQuiz, getResults, goLive, endQuiz } = require('../controllers/quizController');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

router.post('/generate', requireAuth, aiLimiter, upload.single('pdfFile'), generateQuizFromAI);
router.post('/', requireAuth, requireRole('Teacher'), createQuizManual);
router.get('/:id', requireAuth, getQuiz);
router.post('/join', requireAuth, requireRole('Student'), joinQuiz);
router.post('/:id/share', requireAuth, shareQuiz);
router.post('/:id/submit', requireAuth, requireRole('Student'), submitQuiz);
router.get('/:id/results', requireAuth, requireRole('Teacher'), getResults);
router.post('/:id/go-live', requireAuth, requireRole('Teacher'), goLive);
router.post('/:id/end', requireAuth, requireRole('Teacher'), endQuiz);

module.exports = router;
