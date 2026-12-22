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
    return { allowed: enrolled && (await studentQuizOffering(quiz, uid)).allowed, fullView: false };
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

/**
 * A student and a course quiz: { allowed, offeringId }. Enrolled in the quiz's course and, in a merged class's
 * combined course, in one of the programs/sections the quiz is for. offeringId = the student's own offering.
 */
async function studentQuizOffering(quiz, studentId) {
  if (!quiz.courseId) return { allowed: false, offeringId: null };
  const course = await Course.findById(quiz.courseId).select('enrolledStudents mergedClassId').lean();
  if (!course || !course.enrolledStudents.some((s) => String(s) === String(studentId))) return { allowed: false, offeringId: null };
  const merged = require('./mergedClasses');
  if (course.mergedClassId) {
    const ctx = await merged.combinedContext(course);
    const offeringId = ctx?.offeringOf(studentId) || null;
    return { allowed: merged.isTargeted(quiz, offeringId), offeringId };
  }
  const CourseOffering = require('../models/CourseOffering');
  const CourseEnrollment = require('../models/CourseEnrollment');
  const ids = await CourseOffering.find({ lmsCourseId: course._id }).distinct('_id');
  const e = ids.length ? await CourseEnrollment.findOne({ studentId, offeringId: require('mongoose').trusted({ $in: ids }) }).select('offeringId').lean() : null;
  return { allowed: true, offeringId: e?.offeringId || null };
}

// Loads the user fields quizAccess needs.
const loadAccessUser = (userId) => User.findById(userId).select('email role');

module.exports = { monitorRoom, canManage, quizAccess, courseAccess, loadAccessUser, studentQuizOffering };
