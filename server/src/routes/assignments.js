const router = require('express').Router();
const multer = require('multer');
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { aiLimiter } = require('../middleware/rateLimiter');
const { validate, body, idParam, text } = require('../middleware/validate');
const {
  listCourseAssignments,
  createAssignment,
  getAssignment,
  submitAssignment,
  reviewSubmission,
} = require('../controllers/assignmentController');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/pdf' || /\.pdf$/i.test(file.originalname || '')) return cb(null, true);
    const err = new Error('Only PDF files can be submitted');
    err.status = 400;
    err.code = 'VALIDATION_ERROR';
    cb(err);
  },
});

const assignmentFields = [
  text('title', { max: 200 }),
  text('instructions', { max: 5000 }),
  body('dueAt').optional({ values: 'falsy' }).isISO8601().withMessage('must be a valid date').bail().toDate(),
];

const submissionFields = [
  body('content').optional({ values: 'falsy' }).isString().withMessage('must be text')
    .bail().isLength({ max: 30000 }).withMessage('must be at most 30000 characters').trim(),
];

router.get('/courses/:courseId/assignments', requireAuth, validate(idParam('courseId')), listCourseAssignments);
router.post('/courses/:courseId/assignments', requireAuth, requireRole('Teacher'),
  validate(idParam('courseId'), assignmentFields), createAssignment);
router.get('/assignments/:id', requireAuth, validate(idParam()), getAssignment);
router.post('/assignments/:id/submissions', requireAuth, requireRole('Student'), upload.single('pdfFile'),
  validate(idParam(), submissionFields), submitAssignment);
router.post('/assignments/:id/submissions/:submissionId/review', requireAuth, requireRole('Teacher'), aiLimiter,
  validate(idParam(), idParam('submissionId')), reviewSubmission);

module.exports = router;
