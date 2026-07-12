const Lecture = require('../models/Lecture');
const Course = require('../models/Course');

async function createLecture(req, res, next) {
  try {
    const course = await Course.findById(req.params.courseId);
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (course.teacherId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your course' });

    const { title, type, contentUrl, richTextBody, order } = req.body;
    const lecture = await Lecture.create({ courseId: course._id, title, type, contentUrl, richTextBody, order });
    await Course.findByIdAndUpdate(course._id, { $push: { lectures: lecture._id } });
    res.status(201).json({ lecture });
  } catch (err) { next(err); }
}

async function getLectures(req, res, next) {
  try {
    const lectures = await Lecture.find({ courseId: req.params.courseId }).sort({ order: 1 });
    res.json({ lectures });
  } catch (err) { next(err); }
}

async function updateLecture(req, res, next) {
  try {
    const lecture = await Lecture.findById(req.params.id).populate('courseId');
    if (!lecture) return res.status(404).json({ error: 'Lecture not found' });
    if (lecture.courseId.teacherId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your course' });
    Object.assign(lecture, req.body);
    await lecture.save();
    res.json({ lecture });
  } catch (err) { next(err); }
}

async function deleteLecture(req, res, next) {
  try {
    const lecture = await Lecture.findById(req.params.id).populate('courseId');
    if (!lecture) return res.status(404).json({ error: 'Lecture not found' });
    if (lecture.courseId.teacherId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your course' });
    await lecture.deleteOne();
    res.json({ success: true });
  } catch (err) { next(err); }
}

module.exports = { createLecture, getLectures, updateLecture, deleteLecture };
