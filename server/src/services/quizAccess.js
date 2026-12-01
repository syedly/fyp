const Course = require('../models/Course');

// Socket.io room for the teacher's live monitor (names and scores); students never join it.
const monitorRoom = (quizId) => `quiz-monitor:${quizId}`;

// Creator of the quiz, or the teacher who owns its course.
async function canManage(quiz, userId) {
  if (quiz.creatorId.toString() === userId) return true;
  if (!quiz.courseId) return false;
  return !!(await Course.exists({ _id: quiz.courseId, teacherId: userId }));
}

module.exports = { monitorRoom, canManage };
