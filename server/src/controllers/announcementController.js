/**
 * Course announcements (scope 'course'): the course owner posts; the owner and enrolled students read.
 * Enrolled students get a live 'notification' event on their user room (sockets/index.js).
 * University / department announcements are added by the communication module.
 */
const mongoose = require('mongoose');
const Announcement = require('../models/Announcement');
const Course = require('../models/Course');
const User = require('../models/User');
const { courseAccess } = require('../services/quizAccess');
const { notify } = require('../services/notify');

function notifyStudents(req, course, announcement) {
  // Stored for the bell and pushed live ('notification' socket event).
  notify(req.app.get('io'), course.enrolledStudents, {
    type: 'course-announcement', title: `${course.title}: ${announcement.title}`, body: announcement.body.slice(0, 200),
    link: `/courses/${course._id}?tab=announcements`,
    extra: { courseId: course._id, courseTitle: course.title, announcementId: announcement._id },
  });
}

async function createCourseAnnouncement(req, res, next) {
  try {
    const course = await Course.findById(req.params.courseId).select('teacherId enrolledStudents title');
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (course.teacherId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your course' });
    const me = await User.findById(req.user.sub).select('name').lean();
    const announcement = await Announcement.create({
      scope: 'course', courseId: course._id, title: req.body.title, body: req.body.body, pinned: req.body.pinned === true,
      authorId: req.user.sub, authorName: me?.name,
    });
    notifyStudents(req, course, announcement);
    res.status(201).json({ announcement });
  } catch (err) { next(err); }
}

async function listCourseAnnouncements(req, res, next) {
  try {
    const { course, isOwner, isEnrolled } = await courseAccess(req.params.courseId, req.user.sub);
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (!isOwner && !isEnrolled) return res.status(403).json({ error: 'You do not have access to this course' });
    const announcements = await Announcement.find({ scope: 'course', courseId: course._id }).sort({ pinned: -1, createdAt: -1 }).limit(200).lean();
    res.json({ announcements, isOwner });
  } catch (err) { next(err); }
}

async function ownCourseAnnouncement(req, res) {
  const a = await Announcement.findById(req.params.id);
  if (!a || a.scope !== 'course') { res.status(404).json({ error: 'Announcement not found' }); return null; }
  const course = await Course.findById(a.courseId).select('teacherId');
  if (!course || course.teacherId.toString() !== req.user.sub) { res.status(403).json({ error: 'Not your course' }); return null; }
  return a;
}

async function updateCourseAnnouncement(req, res, next) {
  try {
    const a = await ownCourseAnnouncement(req, res);
    if (!a) return;
    if (req.body.title !== undefined) a.title = req.body.title;
    if (req.body.body !== undefined) a.body = req.body.body;
    if (req.body.pinned !== undefined) a.pinned = req.body.pinned === true;
    await a.save();
    res.json({ announcement: a });
  } catch (err) { next(err); }
}

async function deleteCourseAnnouncement(req, res, next) {
  try {
    const a = await ownCourseAnnouncement(req, res);
    if (!a) return;
    await a.deleteOne();
    res.json({ success: true });
  } catch (err) { next(err); }
}

// Signed-in user's course announcements: from enrolled courses (students) or taught courses (teachers).
async function myCourseAnnouncements(req, res, next) {
  try {
    const courseFilter = req.user.role === 'Teacher' ? { teacherId: req.user.sub } : { enrolledStudents: req.user.sub };
    const courses = await Course.find(courseFilter).select('title').lean();
    const titles = Object.fromEntries(courses.map((c) => [String(c._id), c.title]));
    const items = await Announcement.find({ scope: 'course', courseId: mongoose.trusted({ $in: courses.map((c) => c._id) }) })
      .sort({ createdAt: -1 }).limit(Number(req.query.limit) || 30).lean();
    res.json({ announcements: items.map((a) => ({ ...a, courseTitle: titles[String(a.courseId)] })) });
  } catch (err) { next(err); }
}

module.exports = { createCourseAnnouncement, listCourseAnnouncements, updateCourseAnnouncement, deleteCourseAnnouncement, myCourseAnnouncements };
