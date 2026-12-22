const mongoose = require('mongoose');
const Course = require('../models/Course');
const User = require('../models/User');
const CourseOffering = require('../models/CourseOffering');
const Attendance = require('../models/Attendance');
const GradebookEntry = require('../models/GradebookEntry');
const { courseAccess } = require('../services/quizAccess');

/** LMS courses that belong to an official course offering. */
async function officialCourseIds() {
  return new Set((await CourseOffering.distinct('lmsCourseId', { lmsCourseId: mongoose.trusted({ $ne: null }) })).map(String));
}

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

// Student course catalogue: every course, whether I'm enrolled, and the product if it's sold in the marketplace.
async function getCatalog(req, res, next) {
  try {
    const [courses, official] = await Promise.all([
      Course.find({ archivedAt: null }).select('title description teacherId lectures enrolledStudents mergedClassId createdAt').populate('teacherId', 'name').sort({ createdAt: -1 }).lean(),
      officialCourseIds(),
    ]);
    res.json({
      courses: courses.map((c) => {
        return {
          _id: c._id,
          title: c.title,
          description: c.description || '',
          teacherName: c.teacherId?.name || 'Unknown',
          lectureCount: c.lectures.length,
          isEnrolled: c.enrolledStudents.some((s) => s.toString() === req.user.sub),
          // Section and combined-class courses are joined through enrollment, not from the catalog.
          official: !!c.mergedClassId || official.has(String(c._id)),
        };
      }),
    });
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
    const course = await Course.findById(req.params.id).select('enrolledStudents mergedClassId archivedAt');
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (course.enrolledStudents.some((s) => s.toString() === req.user.sub)) return res.json({ success: true });
    // A section's course (or a combined class) is joined through course enrollment, never from the catalog.
    if (course.mergedClassId || course.archivedAt || await CourseOffering.exists({ lmsCourseId: course._id })) {
      return res.status(403).json({ error: 'Students join this course through their section enrollment', code: 'ENROLLMENT_REQUIRED' });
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

    // Attendance % = sessions attended / sessions held; average = mean of the course gradebook (overrides included).
    const [sessions, grades] = await Promise.all([
      Attendance.find({ courseId: course._id }).select('presentStudents.studentId').lean(),
      GradebookEntry.find({ courseId: course._id }).select('studentId score').lean(),
    ]);
    const students = course.enrolledStudents.map((s) => {
      const id = s._id.toString();
      const attended = sessions.filter((a) => a.presentStudents.some((p) => p.studentId?.toString() === id)).length;
      const scores = grades.filter((g) => g.studentId.toString() === id).map((g) => g.score);
      return {
        _id: s._id,
        name: s.name,
        email: s.email,
        attendedSessions: attended,
        attendancePercent: sessions.length ? Math.round((attended / sessions.length) * 100) : null,
        gradedQuizzes: scores.length,
        averageScore: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
      };
    });
    res.json({ students, totalSessions: sessions.length });
  } catch (err) { next(err); }
}

// Teacher: enrol an existing student account into this course by email.
async function enrollStudentByTeacher(req, res, next) {
  try {
    const course = await Course.findById(req.params.id);
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (course.teacherId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your course' });

    const email = String(req.body.email || '').trim().toLowerCase();
    const student = await User.findOne({ email, role: 'Student' }).select('_id name email');
    if (!student) return res.status(404).json({ error: 'No student account found with that email' });

    const already = course.enrolledStudents.some((id) => id.toString() === student._id.toString());
    if (already) return res.json({ success: true, alreadyEnrolled: true, student });

    await Course.findByIdAndUpdate(course._id, { $addToSet: { enrolledStudents: student._id } });
    await User.findByIdAndUpdate(student._id, { $addToSet: { enrolledCourses: course._id } });
    res.status(201).json({ success: true, alreadyEnrolled: false, student });
  } catch (err) { next(err); }
}

module.exports = {
  createCourse,
  getCourses,
  getCatalog,
  getCourse,
  updateCourse,
  deleteCourse,
  enrollCourse,
  getRoster,
  enrollStudentByTeacher,
};
