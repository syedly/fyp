/**
 * Course discussion forum (per LMS course). The course teacher and enrolled students read and post;
 * the teacher pins, locks and deletes anything; authors delete their own posts.
 * New threads notify the class; replies notify the thread author.
 */
const mongoose = require('mongoose');
const ForumThread = require('../models/ForumThread');
const ForumPost = require('../models/ForumPost');
const Course = require('../models/Course');
const { courseAccess } = require('../services/quizAccess');
const { notify } = require('../services/notify');

const fail = (res, status, error, code) => res.status(status).json(code ? { error, code } : { error });

async function access(req, res, courseId) {
  const { course, isOwner, isEnrolled } = await courseAccess(courseId, req.user.sub);
  if (!course) { fail(res, 404, 'Course not found'); return null; }
  if (!isOwner && !isEnrolled) { fail(res, 403, 'You do not have access to this course'); return null; }
  return { course, isOwner };
}

const forumLink = (role, courseId) => `/courses/${courseId}?tab=forum`;

async function listThreads(req, res, next) {
  try {
    const a = await access(req, res, req.params.courseId);
    if (!a) return;
    const threads = await ForumThread.find({ courseId: a.course._id }).sort({ pinned: -1, lastActivityAt: -1 }).limit(200).lean();
    res.json({ threads, isOwner: a.isOwner });
  } catch (err) { next(err); }
}

async function createThread(req, res, next) {
  try {
    const a = await access(req, res, req.params.courseId);
    if (!a) return;
    const me = req.authUser;
    const thread = await ForumThread.create({ courseId: a.course._id, authorId: me._id, authorName: me.name, authorRole: me.role, title: req.body.title, body: req.body.body });
    const course = await Course.findById(a.course._id).select('teacherId enrolledStudents title').lean();
    const io = req.app.get('io');
    const students = (course.enrolledStudents || []).filter((s) => String(s) !== String(me._id));
    notify(io, students, { type: 'forum', title: `New discussion in ${course.title}`, body: thread.title, link: forumLink('Student', course._id) });
    if (String(course.teacherId) !== String(me._id)) notify(io, [course.teacherId], { type: 'forum', title: `New discussion in ${course.title}`, body: thread.title, link: forumLink('Teacher', course._id) });
    res.status(201).json({ thread });
  } catch (err) { next(err); }
}

async function loadThread(req, res) {
  const thread = await ForumThread.findById(req.params.id);
  if (!thread) { fail(res, 404, 'Thread not found'); return null; }
  const a = await access(req, res, thread.courseId);
  if (!a) return null;
  return { thread, ...a };
}

async function getThread(req, res, next) {
  try {
    const x = await loadThread(req, res);
    if (!x) return;
    const posts = await ForumPost.find({ threadId: x.thread._id }).sort({ createdAt: 1 }).limit(500).lean();
    res.json({ thread: x.thread, posts, isOwner: x.isOwner });
  } catch (err) { next(err); }
}

async function replyThread(req, res, next) {
  try {
    const x = await loadThread(req, res);
    if (!x) return;
    if (x.thread.locked && !x.isOwner) return fail(res, 409, 'This thread is locked', 'THREAD_LOCKED');
    const me = req.authUser;
    const post = await ForumPost.create({ threadId: x.thread._id, courseId: x.thread.courseId, authorId: me._id, authorName: me.name, authorRole: me.role, body: req.body.body });
    await ForumThread.updateOne({ _id: x.thread._id }, { $inc: { replyCount: 1 }, $set: { lastActivityAt: new Date() } });
    if (String(x.thread.authorId) !== String(me._id)) {
      notify(req.app.get('io'), [x.thread.authorId], { type: 'forum', title: `${me.name} replied to "${x.thread.title}"`, body: req.body.body.slice(0, 140), link: forumLink(x.thread.authorRole, x.thread.courseId) });
    }
    res.status(201).json({ post });
  } catch (err) { next(err); }
}

/** Teacher only: pin / lock. */
async function moderateThread(req, res, next) {
  try {
    const x = await loadThread(req, res);
    if (!x) return;
    if (!x.isOwner) return fail(res, 403, 'Only the course teacher can moderate', 'NOT_COURSE_OWNER');
    if (req.body.pinned !== undefined) x.thread.pinned = req.body.pinned === true;
    if (req.body.locked !== undefined) x.thread.locked = req.body.locked === true;
    await x.thread.save();
    res.json({ thread: x.thread });
  } catch (err) { next(err); }
}

async function deleteThread(req, res, next) {
  try {
    const x = await loadThread(req, res);
    if (!x) return;
    if (!x.isOwner && String(x.thread.authorId) !== req.user.sub) return fail(res, 403, 'Only the author or the course teacher can delete this', 'FORBIDDEN');
    await ForumPost.deleteMany({ threadId: x.thread._id });
    await x.thread.deleteOne();
    res.json({ success: true });
  } catch (err) { next(err); }
}

async function deletePost(req, res, next) {
  try {
    const post = await ForumPost.findById(req.params.id);
    if (!post) return fail(res, 404, 'Post not found');
    const a = await access(req, res, post.courseId);
    if (!a) return;
    if (!a.isOwner && String(post.authorId) !== req.user.sub) return fail(res, 403, 'Only the author or the course teacher can delete this', 'FORBIDDEN');
    await post.deleteOne();
    await ForumThread.updateOne({ _id: post.threadId, replyCount: mongoose.trusted({ $gt: 0 }) }, { $inc: { replyCount: -1 } });
    res.json({ success: true });
  } catch (err) { next(err); }
}

module.exports = { listThreads, createThread, getThread, replyThread, moderateThread, deleteThread, deletePost };
