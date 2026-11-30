const mongoose = require('mongoose');
const Quiz = require('../models/Quiz');
const Course = require('../models/Course');
const QuizSubmission = require('../models/QuizSubmission');
const GradebookEntry = require('../models/GradebookEntry');
const User = require('../models/User');
const { scoreSubmission } = require('../services/scoring');
const { nextStreak } = require('../services/streak');
const { generateQuiz } = require('../services/aiEngineClient');
const { sendQuizShareEmail } = require('../services/email');

const BLUR_FLAG_THRESHOLD = 3;

function generateAccessCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

async function uniqueAccessCode() {
  let code;
  let exists = true;
  while (exists) {
    code = generateAccessCode();
    exists = await Quiz.exists({ accessCode: code });
  }
  return code;
}

const SOURCE_FIELDS = { url: 'url', youtube: 'youtubeUrl', prompt: 'prompt' };
const DIFFICULTIES = ['easy', 'medium', 'hard'];
// After a teacher ends a quiz, auto-submits triggered by the "quiz-ended" event are still accepted this long.
const END_GRACE_MS = 30 * 1000;

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// Optional courseId for a teacher's new quiz: must be a course they own. Returns the id or null.
async function ownedCourseId(courseId, userId) {
  if (!courseId) return null;
  if (!mongoose.isValidObjectId(courseId)) throw httpError(400, 'Invalid courseId');
  const course = await Course.findById(courseId).select('teacherId');
  if (!course) throw httpError(404, 'Course not found');
  if (course.teacherId.toString() !== userId) throw httpError(403, 'You can only create quizzes for your own courses');
  return course._id;
}

/**
 * Who may see / take a quiz.
 * - creator: always (full view);
 * - teacher-led: the teacher who owns its course (full view) and students enrolled in it;
 * - peer-to-peer: students whose email was invited (sharedWithEmails).
 * Returns { allowed, fullView }.
 */
async function quizAccess(quiz, user) {
  if (quiz.creatorId.toString() === user._id.toString()) return { allowed: true, fullView: true };
  if (quiz.mode === 'teacher-led') {
    if (!quiz.courseId) return { allowed: false };
    const course = await Course.findById(quiz.courseId).select('teacherId enrolledStudents');
    if (!course) return { allowed: false };
    if (course.teacherId.toString() === user._id.toString()) return { allowed: true, fullView: true };
    const enrolled = user.role === 'Student' && course.enrolledStudents.some((s) => s.toString() === user._id.toString());
    return { allowed: enrolled, fullView: false };
  }
  const invited = user.role === 'Student' && quiz.sharedWithEmails.map((e) => e.toLowerCase()).includes(user.email);
  return { allowed: invited, fullView: false };
}

function stripAnswers(quiz) {
  const stripped = quiz.toObject();
  stripped.questions = stripped.questions.map(({ correctOptionIndex, explanation, ...rest }) => rest);
  return stripped;
}

// Manual quiz questions: questionText, exactly 4 options, correctOptionIndex 0-3, optional explanation.
function questionsError(questions) {
  if (!Array.isArray(questions) || questions.length === 0) return 'questions must be a non-empty array';
  for (const [i, q] of questions.entries()) {
    const n = i + 1;
    if (!q || typeof q.questionText !== 'string' || !q.questionText.trim()) return `Question ${n}: questionText is required`;
    if (!Array.isArray(q.options) || q.options.length !== 4 || q.options.some((o) => typeof o !== 'string' || !o.trim()))
      return `Question ${n}: options must be exactly 4 non-empty strings`;
    if (!Number.isInteger(q.correctOptionIndex) || q.correctOptionIndex < 0 || q.correctOptionIndex > 3)
      return `Question ${n}: correctOptionIndex must be 0, 1, 2 or 3`;
    if (q.explanation !== undefined && typeof q.explanation !== 'string') return `Question ${n}: explanation must be text`;
  }
  return null;
}

async function generateQuizFromAI(req, res, next) {
  try {
    const body = req.body || {}; // multipart (pdf) requests arrive with string fields
    const { sourceType } = body;
    if (!['pdf', ...Object.keys(SOURCE_FIELDS)].includes(sourceType))
      return res.status(400).json({ error: 'sourceType must be one of pdf, url, youtube, prompt' });

    let input;
    if (sourceType === 'pdf') {
      if (!req.file) return res.status(400).json({ error: 'Upload a PDF file in the "pdfFile" field' });
    } else {
      const field = SOURCE_FIELDS[sourceType];
      input = typeof body[field] === 'string' ? body[field].trim() : '';
      if (!input) return res.status(400).json({ error: `"${field}" is required for sourceType "${sourceType}"` });
    }

    const numQuestions = body.numQuestions === undefined || body.numQuestions === '' ? 10 : Number(body.numQuestions);
    if (!Number.isInteger(numQuestions) || numQuestions < 1 || numQuestions > 20)
      return res.status(400).json({ error: 'numQuestions must be a whole number from 1 to 20' });
    const difficulty = body.difficulty || 'medium';
    if (!DIFFICULTIES.includes(difficulty))
      return res.status(400).json({ error: 'difficulty must be one of easy, medium, hard' });

    // Mode comes from the role only, never from the request body (doc 06).
    const isTeacher = req.user.role === 'Teacher';
    const courseId = isTeacher ? await ownedCourseId(body.courseId, req.user.sub) : null;

    const aiBody = { difficulty, num_questions: numQuestions };
    if (sourceType === 'url') aiBody.url = input;
    if (sourceType === 'youtube') aiBody.youtube_url = input;
    if (sourceType === 'prompt') aiBody.prompt = input;

    const accessToken = req.headers.authorization?.split(' ')[1];
    const aiResult = await generateQuiz({ sourceType, accessToken, body: aiBody, file: req.file });

    const quiz = await Quiz.create({
      title: aiResult.quizTitle,
      accessCode: isTeacher ? await uniqueAccessCode() : undefined,
      creatorId: req.user.sub,
      creatorRole: req.user.role,
      mode: isTeacher ? 'teacher-led' : 'peer-to-peer',
      courseId,
      sourceType,
      aiModel: aiResult.model || null,
      questions: aiResult.questions,
    });
    res.status(201).json({ quiz });
  } catch (err) { next(err); }
}

async function createQuizManual(req, res, next) {
  try {
    // Teacher-only route: mode comes from the role, never from the body.
    const { title, courseId, questions } = req.body || {};
    if (typeof title !== 'string' || !title.trim()) return res.status(400).json({ error: 'title is required' });
    const problem = questionsError(questions);
    if (problem) return res.status(400).json({ error: problem });

    const quiz = await Quiz.create({
      title: title.trim(),
      accessCode: await uniqueAccessCode(),
      creatorId: req.user.sub,
      creatorRole: req.user.role,
      mode: 'teacher-led',
      courseId: await ownedCourseId(courseId, req.user.sub),
      sourceType: 'manual',
      questions: questions.map(({ questionText, options, correctOptionIndex, explanation }) =>
        ({ questionText: questionText.trim(), options, correctOptionIndex, explanation })),
    });
    res.status(201).json({ quiz });
  } catch (err) { next(err); }
}

async function getQuiz(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Quiz not found' });
    const [quiz, user] = await Promise.all([Quiz.findById(req.params.id), User.findById(req.user.sub).select('email role')]);
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
    if (!user) return res.status(401).json({ error: 'User not found' });

    const access = await quizAccess(quiz, user);
    if (!access.allowed) return res.status(403).json({ error: 'You do not have access to this quiz' });
    if (access.fullView) return res.json({ quiz });

    // Students only see correct answers after they have submitted.
    const hasSubmitted = await QuizSubmission.exists({ quizId: quiz._id, studentId: req.user.sub });
    res.json({ quiz: hasSubmitted ? quiz : stripAnswers(quiz), submitted: !!hasSubmitted });
  } catch (err) { next(err); }
}

async function joinQuiz(req, res, next) {
  try {
    const accessCode = String(req.body?.accessCode || '').trim();
    if (!/^\d{6}$/.test(accessCode)) return res.status(400).json({ error: 'Enter the 6-digit quiz code' });
    const quiz = await Quiz.findOne({ accessCode, isLive: true });
    if (!quiz) return res.status(404).json({ error: 'No live quiz with that code' });
    const enrolled = quiz.courseId && (await Course.exists({ _id: quiz.courseId, enrolledStudents: req.user.sub }));
    if (!enrolled) return res.status(403).json({ error: 'You are not enrolled in the course for this quiz' });
    res.json({ quizId: quiz._id });
  } catch (err) { next(err); }
}

async function shareQuiz(req, res, next) {
  try {
    const quiz = await Quiz.findById(req.params.id);
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
    if (quiz.creatorId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your quiz' });

    const { emails } = req.body;
    quiz.sharedWithEmails.push(...emails);
    await quiz.save();

    const sender = await User.findById(req.user.sub);
    try {
      await sendQuizShareEmail(emails, quiz._id, sender.name);
    } catch (e) {
      console.error('Email send failed:', e.message);
    }
    res.json({ success: true });
  } catch (err) { next(err); }
}

async function submitQuiz(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Quiz not found' });
    const [quiz, user] = await Promise.all([Quiz.findById(req.params.id), User.findById(req.user.sub)]);
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
    if (!user) return res.status(401).json({ error: 'User not found' });
    if (quiz.questions.length === 0) return res.status(400).json({ error: 'This quiz has no questions' });

    // Validate answers: [{ questionIndex, selectedOptionIndex }] with in-range integers, each question at most once.
    const { answers } = req.body || {};
    if (!Array.isArray(answers)) return res.status(400).json({ error: 'answers must be an array' });
    const seen = new Set();
    for (const a of answers) {
      const q = Number.isInteger(a?.questionIndex) ? quiz.questions[a.questionIndex] : undefined;
      if (!q || a.questionIndex < 0) return res.status(400).json({ error: 'Each answer needs a valid questionIndex' });
      if (!Number.isInteger(a.selectedOptionIndex) || a.selectedOptionIndex < 0 || a.selectedOptionIndex >= q.options.length)
        return res.status(400).json({ error: `Invalid selectedOptionIndex for question ${a.questionIndex}` });
      if (seen.has(a.questionIndex)) return res.status(400).json({ error: `Question ${a.questionIndex} was answered twice` });
      seen.add(a.questionIndex);
    }
    const blurEventCount = Number.isInteger(req.body.blurEventCount) && req.body.blurEventCount > 0 ? req.body.blurEventCount : 0;
    const autoSubmitted = req.body.autoSubmitted === true;

    // Who may submit.
    if (quiz.mode === 'teacher-led') {
      const inGrace = quiz.endedAt && Date.now() - quiz.endedAt.getTime() <= END_GRACE_MS;
      if (!quiz.isLive && !inGrace) return res.status(403).json({ error: 'This quiz is not live' });
      const enrolled = quiz.courseId && (await Course.exists({ _id: quiz.courseId, enrolledStudents: user._id }));
      if (!enrolled) return res.status(403).json({ error: 'You are not enrolled in the course for this quiz' });
    } else {
      const isCreator = quiz.creatorId.toString() === req.user.sub;
      const invited = quiz.sharedWithEmails.map((e) => e.toLowerCase()).includes(user.email);
      if (!isCreator && !invited) return res.status(403).json({ error: 'You were not invited to this quiz' });
    }

    const score = scoreSubmission(quiz, answers);
    const flaggedForCheating = blurEventCount >= BLUR_FLAG_THRESHOLD;

    let submission;
    try {
      submission = await QuizSubmission.create({
        quizId: quiz._id,
        studentId: req.user.sub,
        answers: answers.map(({ questionIndex, selectedOptionIndex }) => ({ questionIndex, selectedOptionIndex })),
        score,
        flaggedForCheating,
        blurEventCount,
        autoSubmitted,
      });
    } catch (err) {
      if (err.code === 11000) return res.status(409).json({ error: 'You have already submitted this quiz', code: 'ALREADY_SUBMITTED' });
      throw err;
    }

    // Gradebook sync for teacher-led quizzes; a teacher's manual override is never replaced (doc 06 step 8).
    let gradebookOverrideExists = false;
    if (quiz.mode === 'teacher-led' && quiz.courseId) {
      const existing = await GradebookEntry.findOne({ quizId: quiz._id, studentId: req.user.sub });
      if (!existing) {
        await GradebookEntry.create({ courseId: quiz.courseId, studentId: req.user.sub, quizId: quiz._id, score, source: 'auto' });
      } else if (existing.source === 'manual-override') {
        gradebookOverrideExists = true;
      } else {
        existing.score = score;
        existing.updatedAt = new Date();
        await existing.save();
      }
    }

    // Daily streak (Pakistan time): same day unchanged, next day +1, otherwise back to 1.
    const now = new Date();
    user.streak = nextStreak(user.streak, user.lastActivityDate, now);
    user.lastActivityDate = now;
    await user.save();

    const io = req.app.get('io');
    if (io && quiz.isLive) {
      const total = await QuizSubmission.countDocuments({ quizId: quiz._id });
      io.to(`quiz:${quiz._id}`).emit('submission-update', { totalSubmissions: total, latestStudentId: req.user.sub });
      if (flaggedForCheating) {
        io.to(`quiz:${quiz._id}`).emit('student-flagged', { studentId: req.user.sub, blurEventCount });
      }
    }

    res.json({ score, submission, streak: user.streak, gradebookOverrideExists });
  } catch (err) { next(err); }
}

async function getResults(req, res, next) {
  try {
    const quiz = await Quiz.findById(req.params.id);
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
    if (quiz.creatorId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your quiz' });
    const submissions = await QuizSubmission.find({ quizId: quiz._id }).populate('studentId', 'name email');
    res.json({ submissions });
  } catch (err) { next(err); }
}

async function goLive(req, res, next) {
  try {
    const quiz = await Quiz.findById(req.params.id);
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
    if (quiz.creatorId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your quiz' });
    if (quiz.mode !== 'teacher-led' || !quiz.courseId)
      return res.status(400).json({ error: 'Only teacher-led quizzes that belong to a course can go live' });
    if (quiz.questions.length === 0) return res.status(400).json({ error: 'This quiz has no questions' });
    quiz.isLive = true;
    quiz.endedAt = null;
    await quiz.save();
    res.json({ quiz });
  } catch (err) { next(err); }
}

async function endQuiz(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Quiz not found' });
    const quiz = await Quiz.findById(req.params.id);
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
    if (quiz.creatorId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your quiz' });
    if (!quiz.isLive) return res.status(400).json({ error: 'This quiz is not live' });
    quiz.isLive = false;
    quiz.endedAt = new Date();
    await quiz.save();
    // Students still on the quiz auto-submit what they have (accepted for END_GRACE_MS).
    req.app.get('io')?.to(`quiz:${quiz._id}`).emit('quiz-ended', { quizId: quiz._id });
    res.json({ quiz });
  } catch (err) { next(err); }
}

module.exports = { generateQuizFromAI, createQuizManual, getQuiz, joinQuiz, shareQuiz, submitQuiz, getResults, goLive, endQuiz };
