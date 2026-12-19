const mongoose = require('mongoose');
const Assignment = require('../models/Assignment');
const AssignmentSubmission = require('../models/AssignmentSubmission');
const Course = require('../models/Course');
const { courseAccess } = require('../services/quizAccess');
const { compareSubmissions } = require('../services/assignmentSimilarity');
const { extractAssignmentPdf, reviewAssignment } = require('../services/aiEngineClient');

const MAX_ASSIGNMENT_CHARS = 30000;
const MAX_COMPARISON_SUBMISSIONS = 500;

async function accessibleAssignment(assignmentId, userId) {
  const assignment = await Assignment.findById(assignmentId);
  if (!assignment) return { assignment: null, course: null, isOwner: false, isEnrolled: false };
  const access = await courseAccess(assignment.courseId, userId);
  return { assignment, ...access };
}

async function listCourseAssignments(req, res, next) {
  try {
    const { course, isOwner, isEnrolled } = await courseAccess(req.params.courseId, req.user.sub);
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (!isOwner && !(req.user.role === 'Student' && isEnrolled)) {
      return res.status(403).json({ error: 'You do not have access to this course' });
    }

    const assignments = await Assignment.find({ courseId: course._id }).sort({ dueAt: 1, createdAt: -1 }).lean();
    if (isOwner) {
      const ids = assignments.map((assignment) => assignment._id);
      const counts = await AssignmentSubmission.aggregate([
        { $match: { assignmentId: mongoose.trusted({ $in: ids }) } },
        { $group: { _id: '$assignmentId', count: { $sum: 1 } } },
      ]);
      const countByAssignment = new Map(counts.map((item) => [item._id.toString(), item.count]));
      return res.json({
        assignments: assignments.map((assignment) => ({
          ...assignment,
          submissionCount: countByAssignment.get(assignment._id.toString()) || 0,
        })),
      });
    }

    const ids = assignments.map((assignment) => assignment._id);
    const submissions = await AssignmentSubmission.find({
      assignmentId: mongoose.trusted({ $in: ids }),
      studentId: req.user.sub,
    }).select('assignmentId submittedAt originalFileName').lean();
    const submissionByAssignment = new Map(submissions.map((submission) => [submission.assignmentId.toString(), submission]));
    return res.json({
      assignments: assignments.map((assignment) => ({
        ...assignment,
        submission: submissionByAssignment.get(assignment._id.toString()) || null,
      })),
    });
  } catch (err) { next(err); }
}

async function createAssignment(req, res, next) {
  try {
    const course = await Course.findById(req.params.courseId).select('teacherId');
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (course.teacherId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your course' });

    const assignment = await Assignment.create({
      courseId: course._id,
      title: req.body.title,
      instructions: req.body.instructions,
      dueAt: req.body.dueAt || null,
    });
    res.status(201).json({ assignment });
  } catch (err) { next(err); }
}

async function getAssignment(req, res, next) {
  try {
    const { assignment, isOwner, isEnrolled, course } = await accessibleAssignment(req.params.id, req.user.sub);
    if (!assignment) return res.status(404).json({ error: 'Assignment not found' });
    if (!course || (!isOwner && !(req.user.role === 'Student' && isEnrolled))) {
      return res.status(403).json({ error: 'You do not have access to this assignment' });
    }

    if (!isOwner) {
      const submission = await AssignmentSubmission.findOne({
        assignmentId: assignment._id,
        studentId: req.user.sub,
      }).select('-similarityReview -aiReview');
      return res.json({ assignment, submission, isOwner: false });
    }

    const submissions = await AssignmentSubmission.find({ assignmentId: assignment._id })
      .populate('studentId', 'name email')
      .populate({
        path: 'similarityReview.matchingSubmissionId',
        select: 'studentId',
        populate: { path: 'studentId', select: 'name' },
      })
      .sort({ submittedAt: -1 });
    res.json({ assignment, submissions, isOwner: true });
  } catch (err) { next(err); }
}

async function submitAssignment(req, res, next) {
  try {
    const { assignment, course, isEnrolled } = await accessibleAssignment(req.params.id, req.user.sub);
    if (!assignment) return res.status(404).json({ error: 'Assignment not found' });
    if (!course || req.user.role !== 'Student' || !isEnrolled) {
      return res.status(403).json({ error: 'Only enrolled students can submit this assignment' });
    }

    if (req.file && req.body.content?.trim()) {
      return res.status(400).json({ error: 'Submit either typed text or a PDF, not both.' });
    }

    let content = req.body.content?.trim() || '';
    let originalFileName = null;
    if (req.file) {
      originalFileName = req.file.originalname.slice(0, 255);
      content = await extractAssignmentPdf({
        accessToken: req.headers.authorization.split(' ')[1],
        file: req.file,
      });
    }
    if (content.length < 100) {
      return res.status(400).json({ error: 'An assignment submission must contain at least 100 characters.' });
    }
    if (content.length > MAX_ASSIGNMENT_CHARS) {
      return res.status(413).json({ error: `Assignment submissions must be ${MAX_ASSIGNMENT_CHARS} characters or fewer.`, code: 'ASSIGNMENT_TOO_LONG' });
    }

    const submission = await AssignmentSubmission.findOneAndUpdate(
      { assignmentId: assignment._id, studentId: req.user.sub },
      {
        $set: {
          content,
          originalFileName,
          submittedAt: new Date(),
          similarityReview: { comparedCount: 0, matchingSubmissionId: null, overlapPercent: 0, matchingExcerpts: [], checkedAt: null },
          aiReview: { status: 'not-run', reviewNeeded: false, summary: '', observations: [], caveat: '', checkedAt: null },
        },
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    ).select('-similarityReview -aiReview');
    res.status(201).json({ submission });
  } catch (err) { next(err); }
}

async function reviewSubmission(req, res, next) {
  try {
    const { assignment, course, isOwner } = await accessibleAssignment(req.params.id, req.user.sub);
    if (!assignment) return res.status(404).json({ error: 'Assignment not found' });
    if (!course || !isOwner) return res.status(403).json({ error: 'Only the course teacher can review submissions' });

    const submission = await AssignmentSubmission.findOne({
      _id: req.params.submissionId,
      assignmentId: assignment._id,
    });
    if (!submission) return res.status(404).json({ error: 'Submission not found' });

    const candidates = await AssignmentSubmission.find({ assignmentId: assignment._id })
      .sort({ submittedAt: -1 })
      .limit(MAX_COMPARISON_SUBMISSIONS + 1)
      .select('content studentId submittedAt')
      .lean();
    if (!candidates.some((candidate) => candidate._id.toString() === submission._id.toString())) {
      candidates.push({
        _id: submission._id,
        content: submission.content,
        studentId: submission.studentId,
        submittedAt: submission.submittedAt,
      });
    }
    const comparedSubmissions = candidates
      .filter((candidate) => candidate._id.toString() !== submission._id.toString())
      .slice(0, MAX_COMPARISON_SUBMISSIONS);
    const similarity = compareSubmissions(submission, comparedSubmissions);
    submission.similarityReview = {
      comparedCount: comparedSubmissions.length,
      matchingSubmissionId: similarity.submissionId,
      overlapPercent: similarity.overlapPercent,
      matchingExcerpts: similarity.matchingExcerpts,
      checkedAt: new Date(),
    };

    try {
      const aiReview = await reviewAssignment({
        accessToken: req.headers.authorization.split(' ')[1],
        userId: req.user.sub,
        title: assignment.title,
        instructions: assignment.instructions,
        content: submission.content,
      });
      submission.aiReview = { ...aiReview, checkedAt: new Date() };
    } catch (err) {
      submission.aiReview = {
        status: 'unavailable',
        reviewNeeded: false,
        summary: '',
        observations: [],
        caveat: '',
        errorMessage: err.message || 'AI review could not be completed.',
        checkedAt: new Date(),
      };
    }
    await submission.save();
    const reviewed = await AssignmentSubmission.findById(submission._id)
      .populate('studentId', 'name email')
      .populate({
        path: 'similarityReview.matchingSubmissionId',
        select: 'studentId',
        populate: { path: 'studentId', select: 'name' },
      });
    res.json({ submission: reviewed });
  } catch (err) { next(err); }
}

module.exports = { listCourseAssignments, createAssignment, getAssignment, submitAssignment, reviewSubmission };
