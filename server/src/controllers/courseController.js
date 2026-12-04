const mongoose = require('mongoose');
const Course = require('../models/Course');
const User = require('../models/User');
const Product = require('../models/Product');
const { courseAccess } = require('../services/quizAccess');

// Fields a teacher may change with PATCH /courses/:id (never teacherId, enrolledStudents, lectures).
const EDITABLE_COURSE_FIELDS = ['title', 'description'];

async function createCourse(req, res, next) {
  try {
    const { title, description } = req.body;
    const course = await Course.create({ title, description, teacherId: req.user.sub });
    await User.findByIdAndUpdate(req.user.sub, { $addToSet: { teachingCourses: course._id } });
    res.status(201).json({ course });
  } catch (err) { next(err); }
}

async function getCourses(req, res, next) {
  try {
    let courses;
    if (req.user.role === 'Teacher') {
      courses = await Course.find({ teacherId: req.user.sub }).populate('lectures');
    } else {
      const user = await User.findById(req.user.sub).select('enrolledCourses');
      courses = await Course.find({ _id: mongoose.trusted({ $in: user?.enrolledCourses || [] }) })
        .select('-enrolledStudents')
        .populate('lectures');
    }
    res.json({ courses });
  } catch (err) { next(err); }
}

// Owner or enrolled student only. Students don't get the list of other students.
async function getCourse(req, res, next) {
  try {
    const { course, isOwner, isEnrolled } = await courseAccess(req.params.id, req.user.sub);
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (!isOwner && !isEnrolled) return res.status(403).json({ error: 'You do not have access to this course' });
    const query = Course.findById(course._id).populate('lectures');
    if (!isOwner) query.select('-enrolledStudents');
    res.json({ course: await query });
  } catch (err) { next(err); }
}

async function updateCourse(req, res, next) {
  try {
    const course = await Course.findById(req.params.id);
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (course.teacherId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your course' });
    for (const field of EDITABLE_COURSE_FIELDS) {
      if (req.body[field] !== undefined) course[field] = req.body[field];
    }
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
    const course = await Course.findById(req.params.id).select('enrolledStudents');
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (course.enrolledStudents.some((s) => s.toString() === req.user.sub)) return res.json({ success: true });
    // Courses sold in the marketplace are only joined by buying them (the Stripe webhook enrols the buyer).
    if (await Product.exists({ courseAccessGranted: course._id })) {
      return res.status(403).json({ error: 'This course is sold in the marketplace. Buy it there to get access.', code: 'PURCHASE_REQUIRED' });
    }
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
