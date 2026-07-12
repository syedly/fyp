const QuizSubmission = require('../models/QuizSubmission');
const User = require('../models/User');
const Course = require('../models/Course');
const Quiz = require('../models/Quiz');

async function getLeaderboard(req, res, next) {
  try {
    const { scope = 'global', courseId } = req.query;

    let matchFilter = {};
    if (scope === 'course' && courseId) {
      const quizIds = await Quiz.find({ courseId }).distinct('_id');
      matchFilter = { quizId: { $in: quizIds } };
    }

    const agg = await QuizSubmission.aggregate([
      { $match: matchFilter },
      { $group: { _id: '$studentId', totalScore: { $sum: '$score' }, quizCount: { $sum: 1 } } },
      { $sort: { totalScore: -1 } },
      { $limit: 50 },
    ]);

    const ranked = await Promise.all(agg.map(async (entry, i) => {
      const user = await User.findById(entry._id).select('name email streak totalStudyMinutes');
      return {
        rank: i + 1,
        user,
        totalScore: entry.totalScore,
        streak: user?.streak || 0,
        studyMinutes: user?.totalStudyMinutes || 0,
      };
    }));

    res.json({ entries: ranked });
  } catch (err) { next(err); }
}

module.exports = { getLeaderboard };
