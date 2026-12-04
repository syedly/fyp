const QuizSubmission = require('../models/QuizSubmission');
const Quiz = require('../models/Quiz');
const { courseAccess } = require('../services/quizAccess');

// One aggregation: totals per student, then the user's public fields via $lookup (no query per row).
async function getLeaderboard(req, res, next) {
  try {
    const { scope = 'global', courseId } = req.query;

    let match = {};
    if (scope === 'course') {
      const { course, isOwner, isEnrolled } = await courseAccess(courseId, req.user.sub);
      if (!course) return res.status(404).json({ error: 'Course not found' });
      if (!isOwner && !isEnrolled) return res.status(403).json({ error: 'You do not have access to this course' });
      const quizIds = await Quiz.find({ courseId: course._id }).distinct('_id');
      match = { quizId: { $in: quizIds } };
    }

    const rows = await QuizSubmission.aggregate([
      { $match: match },
      { $group: { _id: '$studentId', totalScore: { $sum: '$score' }, quizCount: { $sum: 1 } } },
      { $sort: { totalScore: -1, _id: 1 } },
      { $limit: 50 },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user',
          pipeline: [{ $project: { name: 1, streak: 1, totalStudyMinutes: 1 } }] } },
      { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
    ]);

    // Emails are deliberately not included: every logged-in user can read this list.
    res.json({
      entries: rows.map((r, i) => ({
        rank: i + 1,
        user: r.user || null,
        totalScore: r.totalScore,
        streak: r.user?.streak || 0,
        studyMinutes: r.user?.totalStudyMinutes || 0,
      })),
    });
  } catch (err) { next(err); }
}

module.exports = { getLeaderboard };
