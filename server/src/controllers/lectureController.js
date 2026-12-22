const Lecture = require('../models/Lecture');
const Course = require('../models/Course');
const { courseAccess } = require('../services/quizAccess');
const { saveUpload, removeStored, sendStoredFile } = require('../services/fileStorage');

// Fields a teacher may change with PATCH /lectures/:id (never courseId).
const EDITABLE_LECTURE_FIELDS = ['title', 'type', 'category', 'contentUrl', 'richTextBody', 'order'];

async function createLecture(req, res, next) {
  try {
    const course = await Course.findById(req.params.courseId);
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (course.teacherId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your course' });

    const { title, type, category, contentUrl, richTextBody, order } = req.body;
    const lecture = await Lecture.create({ courseId: course._id, title, type, category, contentUrl, richTextBody, order });
    await Course.findByIdAndUpdate(course._id, { $push: { lectures: lecture._id } });
    res.status(201).json({ lecture });
  } catch (err) { next(err); }
}

// Owner or enrolled student only.
async function getLectures(req, res, next) {
  try {
    const { course, isOwner, isEnrolled } = await courseAccess(req.params.courseId, req.user.sub);
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (!isOwner && !isEnrolled) return res.status(403).json({ error: 'You do not have access to this course' });
    const lectures = await Lecture.find({ courseId: course._id }).sort({ order: 1 });
    res.json({ lectures });
  } catch (err) { next(err); }
}

// Owner or enrolled student only.
async function getLecture(req, res, next) {
  try {
    const lecture = await Lecture.findById(req.params.id);
    if (!lecture) return res.status(404).json({ error: 'Lecture not found' });
    const { course, isOwner, isEnrolled } = await courseAccess(lecture.courseId, req.user.sub);
    if (!course || (!isOwner && !isEnrolled)) return res.status(403).json({ error: 'You do not have access to this lecture' });
    res.json({ lecture });
  } catch (err) { next(err); }
}

// Teacher uploads a file (PDF, slides, notes...) as a course material or lecture. multipart/form-data.
async function uploadLecture(req, res, next) {
  try {
    const course = await Course.findById(req.params.courseId);
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (course.teacherId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your course' });
    if (!req.file) return res.status(400).json({ error: 'Choose a file to upload', code: 'VALIDATION_ERROR' });

    const file = await saveUpload('materials', req.file);
    const { title, category, richTextBody, order } = req.body;
    const lecture = await Lecture.create({
      courseId: course._id, title, type: 'upload', category: category || 'material', richTextBody, order, file,
    });
    await Course.findByIdAndUpdate(course._id, { $push: { lectures: lecture._id } });
    res.status(201).json({ lecture: await Lecture.findById(lecture._id) });
  } catch (err) { next(err); }
}

// Download an uploaded material: course owner or enrolled student only.
async function downloadLectureFile(req, res, next) {
  try {
    const lecture = await Lecture.findById(req.params.id).select('+file.storedName');
    if (!lecture || !lecture.file?.storedName) return res.status(404).json({ error: 'File not found' });
    const { course, isOwner, isEnrolled } = await courseAccess(lecture.courseId, req.user.sub);
    if (!course || (!isOwner && !isEnrolled)) return res.status(403).json({ error: 'You do not have access to this file' });
    sendStoredFile(res, 'materials', lecture.file);
  } catch (err) { next(err); }
}

async function ownedLecture(req, res) {
  const lecture = await Lecture.findById(req.params.id).populate('courseId', 'teacherId');
  if (!lecture) { res.status(404).json({ error: 'Lecture not found' }); return null; }
  if (!lecture.courseId || lecture.courseId.teacherId.toString() !== req.user.sub) {
    res.status(403).json({ error: 'Not your course' });
    return null;
  }
  return lecture;
}

async function updateLecture(req, res, next) {
  try {
    const lecture = await ownedLecture(req, res);
    if (!lecture) return;
    // An uploaded file stays an upload (its type cannot be switched to a link and back).
    if (lecture.type === 'upload' && req.body.type !== undefined && req.body.type !== 'upload') {
      return res.status(400).json({ error: 'An uploaded file cannot change type; delete it and add a new item', code: 'VALIDATION_ERROR' });
    }
    for (const field of EDITABLE_LECTURE_FIELDS) {
      if (field === 'type' && lecture.type === 'upload') continue;
      if (req.body[field] !== undefined) lecture[field] = req.body[field];
    }
    await lecture.save();
    res.json({ lecture: await Lecture.findById(lecture._id) });
  } catch (err) { next(err); }
}

async function deleteLecture(req, res, next) {
  try {
    const lecture = await ownedLecture(req, res);
    if (!lecture) return;
    await Course.findByIdAndUpdate(lecture.courseId._id, { $pull: { lectures: lecture._id } });
    const stored = await Lecture.findById(lecture._id).select('+file.storedName').lean();
    await lecture.deleteOne();
    await removeStored('materials', stored?.file);
    res.json({ success: true });
  } catch (err) { next(err); }
}

module.exports = { createLecture, getLectures, getLecture, updateLecture, deleteLecture, uploadLecture, downloadLectureFile };
