/**
 * Examination module. Mounted at /api/exams.
 * Office routes need exam.* permissions (Admins only, Super Admin always); /teacher and /student routes check the
 * role here and ownership (allocated offering / own enrollment) in the controller.
 */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { validate, body, query, param, idParam, text, oneOf } = require('../middleware/validate');
const { plainQuery } = require('../middleware/fieldRules');
const { EXAM_TYPES, MARKS_STATUS } = require('../models/Exam');
const c = require('../controllers/examController');

router.use(requireAuth, plainQuery);

const teacher = requireRole('Teacher');
const student = requireRole('Student');
const optId = (name) => query(name).optional().isMongoId().withMessage('must be a valid id');

const examRules = (optional) => [
  (optional ? body('offeringId').not().exists().withMessage('cannot be changed; create a new exam instead') : body('offeringId').isMongoId().withMessage('must be a valid id')),
  oneOf('type', EXAM_TYPES, { optional }),
  text('title', { max: 150, optional: true }),
  (optional ? body('startsAt').optional() : body('startsAt').exists().withMessage('is required')).isISO8601().withMessage('must be a date and time'),
  (optional ? body('durationMinutes').optional() : body('durationMinutes').exists().withMessage('is required')).isInt({ min: 5, max: 600 }).withMessage('must be 5–600 minutes').toInt(),
  text('room', { min: 0, max: 60, optional: true }),
  (optional ? body('totalMarks').optional() : body('totalMarks').exists().withMessage('is required')).isFloat({ min: 1, max: 1000 }).withMessage('must be 1–1000').toFloat(),
  (optional ? body('weightage').optional() : body('weightage').exists().withMessage('is required')).isFloat({ min: 0, max: 100 }).withMessage('must be 0–100').toFloat(),
  text('instructions', { min: 0, max: 2000, optional: true }),
];

/* Teacher: marks entry for allocated offerings */
router.get('/teacher/list', teacher, c.teacherExams);
router.get('/teacher/:id/marks', teacher, validate(idParam()), c.teacherMarks);
router.put('/teacher/:id/marks', teacher, validate(
  idParam(),
  body('marks').isArray({ min: 1, max: 500 }).withMessage('must be a list of 1–500 rows'),
  body('marks.*.studentId').isMongoId().withMessage('must be a valid id'),
  body('marks.*.marks').optional({ values: 'null' }).isFloat({ min: 0, max: 1000 }).withMessage('must be a number from 0').toFloat(),
  body('marks.*.absent').optional().isBoolean({ strict: true }).withMessage('must be true or false'),
  body('submit').optional().isBoolean({ strict: true }).withMessage('must be true or false'),
), c.saveTeacherMarks);

/* Student: own schedule, published results, transcript */
router.get('/student/schedule', student, c.studentExams);
router.get('/student/results', student, c.studentResults);
router.get('/student/transcript', student, c.myTranscript);
router.get('/student/transcript/pdf', student, c.myTranscriptPdf);

/* Grading policy (read: any office that works with results) */
router.get('/grading', requirePermission('exam.grading.manage', 'exam.results.publish', 'exam.marks.view', 'exam.transcripts.view'), c.getGrading);
router.put('/grading', requirePermission('exam.grading.manage'), validate(
  body('gradingScale').isArray({ min: 2, max: 20 }).withMessage('must have 2–20 grades'),
  body('gradingScale.*.grade').isString().withMessage('is required').bail().trim().isLength({ min: 1, max: 4 }).withMessage('must be 1–4 characters'),
  body('gradingScale.*.minPercent').isFloat({ min: 0, max: 100 }).withMessage('must be 0–100'),
  body('gradingScale.*.gradePoints').isFloat({ min: 0, max: 4 }).withMessage('must be 0–4'),
  body('passingPercent').optional().isFloat({ min: 0, max: 100 }).withMessage('must be 0–100').toFloat(),
), c.updateGrading);

/* Transcripts */
router.get('/transcripts/students', requirePermission('exam.transcripts.view'), validate(query('search').optional().isLength({ max: 100 })), c.searchStudents);
router.get('/transcripts/:studentId', requirePermission('exam.transcripts.view'), validate(param('studentId').isMongoId().withMessage('must be a valid id')), c.studentTranscript);
router.get('/transcripts/:studentId/pdf', requirePermission('exam.transcripts.view'), validate(param('studentId').isMongoId().withMessage('must be a valid id')), c.studentTranscriptPdf);

/* Final results per offering */
router.get('/results', requirePermission('exam.marks.view', 'exam.results.publish'), validate(optId('semesterId')), c.resultsOverview);
router.get('/results/:offeringId', requirePermission('exam.marks.view', 'exam.results.publish'), validate(param('offeringId').isMongoId().withMessage('must be a valid id')), c.previewResults);
router.post('/results/:offeringId/publish', requirePermission('exam.results.publish'), validate(param('offeringId').isMongoId().withMessage('must be a valid id')), c.publishResults);

/* Schedule and marks review */
router.get('/', requirePermission('exam.schedule.view', 'exam.schedule.manage', 'exam.marks.view'), validate(
  optId('offeringId'), optId('semesterId'), oneOf('marksStatus', MARKS_STATUS, { optional: true, location: query }), oneOf('type', EXAM_TYPES, { optional: true, location: query }),
  query('from').optional().isISO8601().withMessage('must be a date'), query('to').optional().isISO8601().withMessage('must be a date'),
), c.listExams);
router.post('/', requirePermission('exam.schedule.manage'), validate(examRules(false)), c.createExam);
router.patch('/:id', requirePermission('exam.schedule.manage'), validate(idParam(), examRules(true)), c.updateExam);
router.delete('/:id', requirePermission('exam.schedule.manage'), validate(idParam()), c.deleteExam);
router.get('/:id/marks', requirePermission('exam.marks.view', 'exam.marks.review', 'exam.results.publish'), validate(idParam()), c.examMarksForOffice);
router.post('/:id/return', requirePermission('exam.marks.review'), validate(idParam(), text('remarks', { max: 1000 })), c.returnMarks);
router.post('/:id/publish', requirePermission('exam.results.publish'), validate(idParam()), c.publishMarks);

module.exports = router;
