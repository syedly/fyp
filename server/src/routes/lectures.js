const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { validate, idParam, text, oneOf, intIn, httpUrl } = require('../middleware/validate');
const { createLecture, getLectures, getLecture, updateLecture, deleteLecture, uploadLecture, downloadLectureFile } = require('../controllers/lectureController');
const { uploadOne } = require('../services/fileStorage');

const LECTURE_TYPES = ['video', 'richtext', 'file', 'youtube'];
const lectureFields = (optional) => [
  text('title', { max: 200, optional }),
  oneOf('type', LECTURE_TYPES, { optional }),
  httpUrl('contentUrl'),
  text('richTextBody', { min: 0, max: 50000, optional: true }),
  intIn('order', 0, 10000, { optional: true }),
  oneOf('category', ['lecture', 'material'], { optional: true }),
];

// Mounted at /api/courses (create/list) and /api/lectures (get/update/delete); every handler checks ownership.
router.post('/:courseId/lectures', requireAuth, requireRole('Teacher'), validate(idParam('courseId'), lectureFields(false)), createLecture);
router.post('/:courseId/lectures/upload', requireAuth, requireRole('Teacher'), validate(idParam('courseId')), uploadOne('file'), validate(
  text('title', { max: 200 }), oneOf('category', ['lecture', 'material'], { optional: true }),
  text('richTextBody', { min: 0, max: 5000, optional: true }), intIn('order', 0, 10000, { optional: true }),
), uploadLecture);
router.get('/:id/file', requireAuth, validate(idParam()), downloadLectureFile);
router.get('/:courseId/lectures', requireAuth, validate(idParam('courseId')), getLectures);
router.get('/:id', requireAuth, validate(idParam()), getLecture);
router.patch('/:id', requireAuth, requireRole('Teacher'), validate(idParam(), lectureFields(true)), updateLecture);
router.delete('/:id', requireAuth, requireRole('Teacher'), validate(idParam()), deleteLecture);

module.exports = router;
