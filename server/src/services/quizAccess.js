const Course = require('../models/Course');
const User = require('../models/User');

// Socket.io room for the teacher's live monitor (names and scores); students never join it.
const monitorRoom = (quizId) => `quiz-monitor:${quizId}`;

// Creator of the quiz, or the teacher who owns its course.
async function canManage(quiz, userId) {
  if (quiz.creatorId.toString() === userId) return true;
  if (!quiz.courseId) return false;
  return !!(await Course.exists({ _id: quiz.courseId, teacherId: userId }));
}

/**
 * Who may see / take a quiz.
 * - creator: always (full view);
 * - teacher-led: the teacher who owns its course (full view) and students enrolled in it;
 * - peer-to-peer: students whose email was invited (sharedWithEmails).
 * `user` needs _id, role and email. Returns { allowed, fullView }.
 */
async function quizAccess(quiz, user) {
  const uid = user._id.toString();
  if (quiz.creatorId.toString() === uid) return { allowed: true, fullView: true };
  if (quiz.mode === 'teacher-led') {
    if (!quiz.courseId) return { allowed: false };
    const course = await Course.findById(quiz.courseId).select('teacherId enrolledStudents');
    if (!course) return { allowed: false };
    if (course.teacherId.toString() === uid) return { allowed: true, fullView: true };
    const enrolled = user.role === 'Student' && course.enrolledStudents.some((s) => s.toString() === uid);
    return { allowed: enrolled, fullView: false };
  }
  const invited = user.role === 'Student' && quiz.sharedWithEmails.map((e) => e.toLowerCase()).includes(user.email);
  return { allowed: invited, fullView: false };
}

/**
 * The caller's relation to a course: { course, isOwner, isEnrolled }, or { course: null } if it doesn't exist.
 * `select` lets callers load extra fields in the same query.
 */
async function courseAccess(courseId, userId, select = '') {
  const course = await Course.findById(courseId).select(`teacherId enrolledStudents ${select}`.trim());
  if (!course) return { course: null, isOwner: false, isEnrolled: false };
  return {
    course,
    isOwner: course.teacherId.toString() === userId,
    isEnrolled: course.enrolledStudents.some((s) => s.toString() === userId),
  };
}

// Loads the user fields quizAccess needs.
const loadAccessUser = (userId) => User.findById(userId).select('email role');

module.exports = { monitorRoom, canManage, quizAccess, courseAccess, loadAccessUser };
