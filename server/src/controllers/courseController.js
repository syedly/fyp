const Course = require('../models/Course');
const User = require('../models/User');

async function createCourse(req, res, next) {
  try {
    const { title, description } = req.body;
    if (!title) return res.status(400).json({ error: 'Title required' });
    const course = await Course.create({ title, description, teacherId: req.user.sub });
    await User.findByIdAndUpdate(req.user.sub, { $push: { teachingCourses: course._id } });
    res.status(201).json({ course });
  } catch (err) { next(err); }
}

async function getCourses(req, res, next) {
  try {
    let courses;
    if (req.user.role === 'Teacher') {
      courses = await Course.find({ teacherId: req.user.sub }).populate('lectures');
    } else {
      const user = await User.findById(req.user.sub);
      courses = await Course.find({ _id: { $in: user.enrolledCourses } }).populate('lectures');
    }
    res.json({ courses });
  } catch (err) { next(err); }
}

async function getCourse(req, res, next) {
  try {
    const course = await Course.findById(req.params.id).populate('lectures');
    if (!course) return res.status(404).json({ error: 'Course not found' });
    res.json({ course });
  } catch (err) { next(err); }
}

async function updateCourse(req, res, next) {
  try {
    const course = await Course.findById(req.params.id);
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (course.teacherId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your course' });
    Object.assign(course, req.body);
    await course.save();
    res.json({ course });
  } catch (err) { next(err); }
}

async function deleteCourse(req, res, next) {
  try {
    const course = await Course.findById(req.params.id);
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (course.teacherId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your course' });
    await course.deleteOne();
    res.json({ success: true });
  } catch (err) { next(err); }
}

async function enrollCourse(req, res, next) {
  try {
    const course = await Course.findById(req.params.id);
    if (!course) return res.status(404).json({ error: 'Course not found' });
    await Course.findByIdAndUpdate(req.params.id, { $addToSet: { enrolledStudents: req.user.sub } });
    await User.findByIdAndUpdate(req.user.sub, { $addToSet: { enrolledCourses: req.params.id } });
    res.json({ success: true });
  } catch (err) { next(err); }
}

async function getRoster(req, res, next) {
  try {
    const course = await Course.findById(req.params.id).populate('enrolledStudents', 'name email');
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (course.teacherId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your course' });
    res.json({ students: course.enrolledStudents });
  } catch (err) { next(err); }
}

module.exports = { createCourse, getCourses, getCourse, updateCourse, deleteCourse, enrollCourse, getRoster };
