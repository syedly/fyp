/**
 * Assignments and submissions.
 * - The course owner (the teacher; for an offering, the allocated teacher) creates, edits, deletes and grades.
 * - Enrolled students list assignments, submit (text and/or a file) and see only their own submission.
 * - Late work: rejected with 400 DEADLINE_PASSED unless the assignment allows it; accepted late work is flagged.
 * - A student may resubmit until the work is graded.
 */
const mongoose = require('mongoose');
const Assignment = require('../models/Assignment');
const Submission = require('../models/Submission');
const Course = require('../models/Course');
const { courseAccess } = require('../services/quizAccess');
const { saveUpload, removeStored, sendStoredFile, fileInfo } = require('../services/fileStorage');

const notFound = (res, what = 'Assignment') => res.status(404).json({ error: `${what} not found` });
const forbidden = (res, msg = 'You do not have access to this course') => res.status(403).json({ error: msg });

function publicAssignment(a, extra = {}) {
  const o = a.toObject ? a.toObject() : { ...a };
  return { ...o, attachment: fileInfo(o.attachment), isOpen: new Date() <= new Date(o.dueAt), ...extra };
}
function publicSubmission(s) {
  const o = s.toObject ? s.toObject() : { ...s };
  return { ...o, file: fileInfo(o.file) };
}

// Loads an assignment and the caller's relation to its course.
async function loadAssignment(id, userId, select = '') {
  const assignment = await Assignment.findById(id).select(select);
  if (!assignment) return { assignment: null };
  const access = await courseAccess(assignment.courseId, userId);
  return { assignment, ...access };
}

async function createAssignment(req, res, next) {
  try {
    const course = await Course.findById(req.params.courseId).select('teacherId');
    if (!course) return notFound(res, 'Course');
    if (course.teacherId.toString() !== req.user.sub) return forbidden(res, 'Not your course');
    const { title, description, dueAt, totalMarks, allowLate } = req.body;
    const attachment = await saveUpload('assignments', req.file);
    const assignment = await Assignment.create({
      courseId: course._id, title, description, dueAt, totalMarks, allowLate: allowLate === true, attachment: attachment || undefined, createdBy: req.user.sub,
    });
    res.status(201).json({ assignment: publicAssignment(await Assignment.findById(assignment._id)) });
  } catch (err) { next(err); }
}

// Owner: every assignment with submission counts. Enrolled student: every assignment with their own status.
async function listAssignments(req, res, next) {
  try {
    const { course, isOwner, isEnrolled } = await courseAccess(req.params.courseId, req.user.sub);
    if (!course) return notFound(res, 'Course');
    if (!isOwner && !isEnrolled) return forbidden(res);
    const assignments = await Assignment.find({ courseId: course._id }).sort({ dueAt: 1 }).lean();
    const ids = assignments.map((a) => a._id);
    if (isOwner) {
      const counts = await Submission.aggregate([
        { $match: { assignmentId: { $in: ids } } },
        { $group: { _id: '$assignmentId', submitted: { $sum: 1 }, graded: { $sum: { $cond: [{ $eq: ['$status', 'Graded'] }, 1, 0] } }, late: { $sum: { $cond: ['$isLate', 1, 0] } } } },
      ]);
      const byId = Object.fromEntries(counts.map((c) => [String(c._id), c]));
      return res.json({
        isOwner: true,
        enrolledCount: course.enrolledStudents.length,
        assignments: assignments.map((a) => {
          const c = byId[String(a._id)] || {};
          return publicAssignment(a, { submitted: c.submitted || 0, graded: c.graded || 0, late: c.late || 0, pendingGrading: (c.submitted || 0) - (c.graded || 0) });
        }),
      });
    }
    const mine = await Submission.find({ assignmentId: mongoose.trusted({ $in: ids }), studentId: req.user.sub }).lean();
    const subById = Object.fromEntries(mine.map((s) => [String(s.assignmentId), publicSubmission(s)]));
    res.json({ isOwner: false, assignments: assignments.map((a) => publicAssignment(a, { mySubmission: subById[String(a._id)] || null })) });
  } catch (err) { next(err); }
}

async function getAssignment(req, res, next) {
  try {
    const { assignment, course, isOwner, isEnrolled } = await loadAssignment(req.params.id, req.user.sub);
    if (!assignment) return notFound(res);
    if (!course || (!isOwner && !isEnrolled)) return forbidden(res);
    const extra = isOwner ? {} : { mySubmission: await Submission.findOne({ assignmentId: assignment._id, studentId: req.user.sub }).then((s) => (s ? publicSubmission(s) : null)) };
    res.json({ assignment: publicAssignment(assignment, extra), isOwner });
  } catch (err) { next(err); }
}

async function updateAssignment(req, res, next) {
  try {
    const { assignment, course, isOwner } = await loadAssignment(req.params.id, req.user.sub, '+attachment.storedName');
    if (!assignment) return notFound(res);
    if (!course || !isOwner) return forbidden(res, 'Not your course');
    for (const f of ['title', 'description', 'dueAt', 'totalMarks']) if (req.body[f] !== undefined) assignment[f] = req.body[f];
    if (req.body.allowLate !== undefined) assignment.allowLate = req.body.allowLate === true;
    if (req.file) {
      const old = assignment.attachment?.toObject?.();
      assignment.attachment = await saveUpload('assignments', req.file);
      await removeStored('assignments', old);
    }
    const graded = await Submission.findOne({ assignmentId: assignment._id, status: 'Graded', marks: mongoose.trusted({ $gt: assignment.totalMarks }) });
    if (graded) return res.status(400).json({ error: 'Some work is already graded above the new total marks', code: 'VALIDATION_ERROR' });
    await assignment.save();
    res.json({ assignment: publicAssignment(await Assignment.findById(assignment._id)) });
  } catch (err) { next(err); }
}

async function deleteAssignment(req, res, next) {
  try {
    const { assignment, course, isOwner } = await loadAssignment(req.params.id, req.user.sub, '+attachment.storedName');
    if (!assignment) return notFound(res);
    if (!course || !isOwner) return forbidden(res, 'Not your course');
    const subs = await Submission.find({ assignmentId: assignment._id }).select('+file.storedName').lean();
    await Submission.deleteMany({ assignmentId: assignment._id });
    await assignment.deleteOne();
    await removeStored('assignments', assignment.attachment);
    await Promise.all(subs.map((s) => removeStored('submissions', s.file)));
    res.json({ success: true, removedSubmissions: subs.length });
  } catch (err) { next(err); }
}

async function downloadAttachment(req, res, next) {
  try {
    const { assignment, course, isOwner, isEnrolled } = await loadAssignment(req.params.id, req.user.sub, '+attachment.storedName');
    if (!assignment) return notFound(res);
    if (!course || (!isOwner && !isEnrolled)) return forbidden(res);
    sendStoredFile(res, 'assignments', assignment.attachment);
  } catch (err) { next(err); }
}

// Student submits (or resubmits before grading). multipart/form-data: text and/or file.
async function submitAssignment(req, res, next) {
  try {
    const { assignment, course, isEnrolled } = await loadAssignment(req.params.id, req.user.sub);
    if (!assignment) return notFound(res);
    if (!course || !isEnrolled) return forbidden(res, 'You are not enrolled in this course');
    const text = (req.body.text || '').trim();
    if (!text && !req.file) return res.status(400).json({ error: 'Add a file or some text to submit', code: 'VALIDATION_ERROR' });

    const now = new Date();
    const isLate = now > assignment.dueAt;
    if (isLate && !assignment.allowLate) return res.status(400).json({ error: 'The deadline has passed for this assignment', code: 'DEADLINE_PASSED' });

    const existing = await Submission.findOne({ assignmentId: assignment._id, studentId: req.user.sub }).select('+file.storedName');
    if (existing?.status === 'Graded') return res.status(409).json({ error: 'This work is already graded and cannot be changed', code: 'ALREADY_GRADED' });

    const file = await saveUpload('submissions', req.file);
    let submission;
    if (existing) {
      const oldFile = existing.file?.toObject?.();
      existing.text = text;
      if (file) existing.file = file;
      existing.submittedAt = now;
      existing.isLate = isLate;
      submission = await existing.save();
      if (file) await removeStored('submissions', oldFile);
    } else {
      submission = await Submission.create({
        assignmentId: assignment._id, courseId: assignment.courseId, studentId: req.user.sub, text, file: file || undefined, submittedAt: now, isLate,
      });
    }
    res.status(existing ? 200 : 201).json({ submission: publicSubmission(await Submission.findById(submission._id)), resubmitted: !!existing });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Submission already exists; try again', code: 'DUPLICATE' });
    next(err);
  }
}

// Owner: every enrolled student with their submission (or "missing").
async function listSubmissions(req, res, next) {
  try {
    const { assignment, course, isOwner } = await loadAssignment(req.params.id, req.user.sub);
    if (!assignment) return notFound(res);
    if (!course || !isOwner) return forbidden(res, 'Not your course');
    const [full, subs] = await Promise.all([
      Course.findById(course._id).select('enrolledStudents').populate('enrolledStudents', 'name email').lean(),
      Submission.find({ assignmentId: assignment._id }).populate('studentId', 'name email').lean(),
    ]);
    const byStudent = Object.fromEntries(subs.map((s) => [String(s.studentId?._id), s]));
    const rows = (full.enrolledStudents || []).map((st) => {
      const s = byStudent[String(st._id)];
      return { student: { _id: st._id, name: st.name, email: st.email }, submission: s ? publicSubmission({ ...s, studentId: st._id }) : null };
    });
    // Work from students who have since left the course is still shown.
    for (const s of subs) if (!rows.some((r) => String(r.student._id) === String(s.studentId?._id))) {
      rows.push({ student: { _id: s.studentId?._id, name: s.studentId?.name || 'Former student', email: s.studentId?.email }, submission: publicSubmission({ ...s, studentId: s.studentId?._id }), leftCourse: true });
    }
    res.json({ assignment: publicAssignment(assignment), rows });
  } catch (err) { next(err); }
}

async function loadSubmission(req, res) {
  const submission = await Submission.findById(req.params.id).select('+file.storedName');
  if (!submission) { notFound(res, 'Submission'); return {}; }
  const { course, isOwner } = await courseAccess(submission.courseId, req.user.sub);
  return { submission, course, isOwner };
}

async function gradeSubmission(req, res, next) {
  try {
    const { submission, course, isOwner } = await loadSubmission(req, res);
    if (!submission) return;
    if (!course || !isOwner) return forbidden(res, 'Not your course');
    const assignment = await Assignment.findById(submission.assignmentId).select('totalMarks');
    const marks = Number(req.body.marks);
    if (!assignment || marks > assignment.totalMarks) {
      return res.status(400).json({ error: `marks: must be at most ${assignment?.totalMarks}`, code: 'VALIDATION_ERROR' });
    }
    submission.marks = marks;
    submission.feedback = (req.body.feedback || '').trim();
    submission.status = 'Graded';
    submission.gradedAt = new Date();
    submission.gradedBy = req.user.sub;
    await submission.save();
    res.json({ submission: publicSubmission(await Submission.findById(submission._id)) });
  } catch (err) { next(err); }
}

// The student who submitted, or the course owner.
async function downloadSubmission(req, res, next) {
  try {
    const { submission, course, isOwner } = await loadSubmission(req, res);
    if (!submission) return;
    if (!course || (!isOwner && String(submission.studentId) !== req.user.sub)) return forbidden(res, 'You do not have access to this file');
    sendStoredFile(res, 'submissions', submission.file);
  } catch (err) { next(err); }
}

// Student: all of their assignments across enrolled courses (for the portal / dashboard).
async function myAssignments(req, res, next) {
  try {
    const courses = await Course.find({ enrolledStudents: req.user.sub }).select('title').lean();
    const assignments = await Assignment.find({ courseId: mongoose.trusted({ $in: courses.map((c) => c._id) }) }).sort({ dueAt: 1 }).lean();
    const subs = await Submission.find({ studentId: req.user.sub, assignmentId: mongoose.trusted({ $in: assignments.map((a) => a._id) }) }).lean();
    const subById = Object.fromEntries(subs.map((s) => [String(s.assignmentId), publicSubmission(s)]));
    const titles = Object.fromEntries(courses.map((c) => [String(c._id), c.title]));
    res.json({
      assignments: assignments.map((a) => publicAssignment(a, { courseTitle: titles[String(a.courseId)], mySubmission: subById[String(a._id)] || null })),
    });
  } catch (err) { next(err); }
}

// Teacher: ungraded submissions across their courses (for the dashboard).
async function pendingGrading(req, res, next) {
  try {
    const courses = await Course.find({ teacherId: req.user.sub }).select('title').lean();
    const rows = await Submission.aggregate([
      { $match: { courseId: { $in: courses.map((c) => c._id) }, status: 'Submitted' } },
      { $group: { _id: '$assignmentId', pending: { $sum: 1 }, courseId: { $first: '$courseId' } } },
    ]);
    const assignments = await Assignment.find({ _id: mongoose.trusted({ $in: rows.map((r) => r._id) }) }).select('title dueAt').lean();
    const aById = Object.fromEntries(assignments.map((a) => [String(a._id), a]));
    const titles = Object.fromEntries(courses.map((c) => [String(c._id), c.title]));
    res.json({
      total: rows.reduce((n, r) => n + r.pending, 0),
      items: rows.map((r) => ({ assignmentId: r._id, title: aById[String(r._id)]?.title, dueAt: aById[String(r._id)]?.dueAt, courseId: r.courseId, courseTitle: titles[String(r.courseId)], pending: r.pending })),
    });
  } catch (err) { next(err); }
}

module.exports = {
  createAssignment, listAssignments, getAssignment, updateAssignment, deleteAssignment, downloadAttachment,
  submitAssignment, listSubmissions, gradeSubmission, downloadSubmission, myAssignments, pendingGrading,
};
