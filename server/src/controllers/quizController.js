const mongoose = require('mongoose');
const Quiz = require('../models/Quiz');
const Course = require('../models/Course');
const QuizSubmission = require('../models/QuizSubmission');
const GradebookEntry = require('../models/GradebookEntry');
const User = require('../models/User');
const { scoreSubmission } = require('../services/scoring');
const { nextStreak } = require('../services/streak');
const { monitorRoom, canManage, quizAccess, studentQuizOffering } = require('../services/quizAccess');
const mergedClasses = require('../services/mergedClasses');

// Simple shape check (something@something.tld); real delivery is up to the email service.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const { generateQuiz } = require('../services/aiEngineClient');
const { aiToken, logAi, currentPolicy } = require('../services/aiPolicy');
const { recordQuizOutcomeMemory } = require('../services/userMemory');
const { sendQuizShareEmail, isEmailConfigured } = require('../services/email');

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
const MAX_QUIZ_SECONDS = 3 * 60 * 60;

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

// Merged class: the programs/sections (original offerings) a course quiz is for; [] = every student.
async function quizTargets(courseId, raw) {
  if (!courseId) return [];
  const course = await Course.findById(courseId).select('mergedClassId archivedAt').lean();
  if (course?.archivedAt) throw httpError(409, 'This combined class was unmerged; its course is kept for records only');
  return (await mergedClasses.parseTargets(course, raw)) || [];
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
    const targets = isTeacher ? await quizTargets(courseId, body.targetOfferingIds) : [];

    const aiBody = { difficulty, num_questions: numQuestions };
    if (sourceType === 'url') aiBody.url = input;
    if (sourceType === 'youtube') aiBody.youtube_url = input;
    if (sourceType === 'prompt') aiBody.prompt = input;

    // A token for this one AI feature (checked by requireAi on the route), not the user's own access token.
    const accessToken = aiToken(req.authUser, req.aiFeature);
    const started = Date.now();
    let aiResult;
    try {
      aiResult = await generateQuiz({ sourceType, accessToken, userId: req.user.sub, body: aiBody, file: req.file });
    } catch (err) {
      await logAi(req.authUser, req.aiFeature, `Quiz from ${sourceType}`, { status: 'error', ms: Date.now() - started, error: err.message });
      throw err;
    }
    // Spec v2 Phase 13: with the "review" AI setting a teacher's AI quiz must be approved before it goes live or is shared.
    const review = isTeacher && (await currentPolicy()).publish === 'review';

    const quiz = await Quiz.create({
      title: aiResult.quizTitle,
      accessCode: isTeacher ? await uniqueAccessCode() : undefined,
      creatorId: req.user.sub,
      creatorRole: req.user.role,
      mode: isTeacher ? 'teacher-led' : 'peer-to-peer',
      courseId,
      targetOfferingIds: targets,
      sourceType,
      aiModel: aiResult.model || null,
      questions: aiResult.questions,
      aiReview: review ? { required: true, approvedAt: null } : undefined,
    });
    await logAi(req.authUser, req.aiFeature, `Quiz from ${sourceType} (${numQuestions} questions)`, { model: aiResult.model || null, ms: Date.now() - started, refId: quiz._id });
    res.status(201).json({ quiz });
  } catch (err) { next(err); }
}

// The chat assistant's create_quiz skill (ai-engine/skills/create_quiz) calls this with a topic: the same
// generation and saving as a quiz from a prompt, under the same AI settings (requireAi on the route).
function createQuizFromAssistant(req, res, next) {
  const { topic, numQuestions, difficulty } = req.body || {};
  req.body = { sourceType: 'prompt', prompt: topic, numQuestions, difficulty };
  return generateQuizFromAI(req, res, next);
}

async function createQuizManual(req, res, next) {
  try {
    // Teacher-only route: mode comes from the role, never from the body.
    const { title, courseId, questions } = req.body || {};
    if (typeof title !== 'string' || !title.trim()) return res.status(400).json({ error: 'title is required' });
    const problem = questionsError(questions);
    if (problem) return res.status(400).json({ error: problem });
    const ownCourse = await ownedCourseId(courseId, req.user.sub);

    const quiz = await Quiz.create({
      title: title.trim(),
      accessCode: await uniqueAccessCode(),
      creatorId: req.user.sub,
      creatorRole: req.user.role,
      mode: 'teacher-led',
      courseId: ownCourse,
      targetOfferingIds: await quizTargets(ownCourse, req.body.targetOfferingIds),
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
    if (access.fullView) {
      const course = quiz.courseId ? await Course.findById(quiz.courseId).select('title') : null;
      return res.json({ quiz, course: course ? { _id: course._id, title: course.title } : null, canManage: true });
    }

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
    if (!(await studentQuizOffering(quiz, req.user.sub)).allowed) return res.status(403).json({ error: 'This quiz is not for your program/section', code: 'NOT_TARGETED' });
    res.json({ quizId: quiz._id });
  } catch (err) { next(err); }
}

async function shareQuiz(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Quiz not found' });
    const quiz = await Quiz.findById(req.params.id);
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
    if (quiz.creatorId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your quiz' });
    if (quiz.mode !== 'peer-to-peer')
      return res.status(400).json({ error: 'Only practice (peer-to-peer) quizzes can be shared. Teacher-led quizzes use the access code.' });

    const raw = Array.isArray(req.body?.emails) ? req.body.emails : [];
    const emails = [...new Set(raw.map((e) => (typeof e === 'string' ? e.trim().toLowerCase() : '')))].filter(Boolean);
    if (emails.length === 0) return res.status(400).json({ error: 'Enter at least one email address' });
    const invalid = emails.filter((e) => !EMAIL_RE.test(e));
    if (invalid.length) return res.status(400).json({ error: `Invalid email address: ${invalid.join(', ')}` });

    await Quiz.updateOne({ _id: quiz._id }, { $addToSet: { sharedWithEmails: { $each: emails } } });

    // The link works without email; email is only sent when an email service is configured.
    const shareLink = `${process.env.CLIENT_URL}/quiz/${quiz._id}/take`;
    let emailSent = false;
    if (isEmailConfigured()) {
      try {
        const sender = await User.findById(req.user.sub).select('name');
        emailSent = await sendQuizShareEmail(emails, quiz._id, sender?.name || 'A classmate');
      } catch (e) {
        console.error('Email send failed:', e.message);
      }
    }
    res.json({ success: true, shareLink, emailSent, sharedWith: emails });
  } catch (err) { next(err); }
}

// GET /quizzes/mine — quizzes I created, newest first.
async function listMyQuizzes(req, res, next) {
  try {
    const quizzes = await Quiz.find({ creatorId: req.user.sub })
      .sort({ createdAt: -1 })
      .populate('courseId', 'title')
      .lean();
    const counts = await submissionCounts(quizzes.map((q) => q._id));
    res.json({
      quizzes: quizzes.map((q) => ({
        _id: q._id,
        title: q.title,
        mode: q.mode,
        sourceType: q.sourceType,
        course: q.courseId ? { _id: q.courseId._id, title: q.courseId.title } : null,
        isLive: q.isLive,
        accessCode: q.mode === 'teacher-led' ? q.accessCode : undefined,
        questionCount: q.questions.length,
        submissionCount: counts.get(q._id.toString()) || 0,
        createdAt: q.createdAt,
      })),
    });
  } catch (err) { next(err); }
}

// GET /quizzes/shared-with-me — practice quizzes other people invited me to.
async function listSharedWithMe(req, res, next) {
  try {
    const me = await User.findById(req.user.sub).select('email');
    if (!me) return res.status(401).json({ error: 'User not found' });
    const quizzes = await Quiz.find({ mode: 'peer-to-peer', sharedWithEmails: me.email, creatorId: mongoose.trusted({ $ne: me._id }) })
      .sort({ createdAt: -1 })
      .populate('creatorId', 'name')
      .lean();
    const mine = await QuizSubmission.find({ studentId: me._id, quizId: mongoose.trusted({ $in: quizzes.map((q) => q._id) }) }).select('quizId score').lean();
    const scoreByQuiz = new Map(mine.map((s) => [s.quizId.toString(), s.score]));
    res.json({
      quizzes: quizzes.map((q) => ({
        _id: q._id,
        title: q.title,
        creatorName: q.creatorId?.name || 'Unknown',
        questionCount: q.questions.length,
        submitted: scoreByQuiz.has(q._id.toString()),
        score: scoreByQuiz.get(q._id.toString()) ?? null,
        createdAt: q.createdAt,
      })),
    });
  } catch (err) { next(err); }
}

// GET /courses/:courseId/quizzes — owner teacher: management view; enrolled student: limited view.
async function listCourseQuizzes(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.courseId)) return res.status(404).json({ error: 'Course not found' });
    const course = await Course.findById(req.params.courseId).select('teacherId enrolledStudents mergedClassId');
    if (!course) return res.status(404).json({ error: 'Course not found' });
    const isOwner = course.teacherId.toString() === req.user.sub;
    const isEnrolled = course.enrolledStudents.some((s) => s.toString() === req.user.sub);
    if (!isOwner && !isEnrolled) return res.status(403).json({ error: 'You do not have access to this course' });

    let quizzes = await Quiz.find({ courseId: course._id, mode: 'teacher-led' }).sort({ createdAt: -1 }).lean();
    if (!isOwner && course.mergedClassId) {
      const ctx = await mergedClasses.combinedContext(course);
      const mine = ctx?.offeringOf(req.user.sub) || null;
      quizzes = quizzes.filter((q) => mergedClasses.isTargeted(q, mine));
    }
    if (isOwner) {
      const counts = await submissionCounts(quizzes.map((q) => q._id));
      return res.json({
        role: 'owner',
        quizzes: quizzes.map((q) => ({
          _id: q._id,
          title: q.title,
          isLive: q.isLive,
          accessCode: q.accessCode,
          questionCount: q.questions.length,
          submissionCount: counts.get(q._id.toString()) || 0,
          targetOfferingIds: q.targetOfferingIds || [],
          createdAt: q.createdAt,
        })),
      });
    }
    // Students: never the access code or the questions.
    const mine = await QuizSubmission.find({ studentId: req.user.sub, quizId: mongoose.trusted({ $in: quizzes.map((q) => q._id) }) }).select('quizId score').lean();
    const scoreByQuiz = new Map(mine.map((s) => [s.quizId.toString(), s.score]));
    res.json({
      role: 'student',
      quizzes: quizzes.map((q) => ({
        _id: q._id,
        title: q.title,
        isLive: q.isLive,
        submitted: scoreByQuiz.has(q._id.toString()),
        score: scoreByQuiz.get(q._id.toString()) ?? null,
      })),
    });
  } catch (err) { next(err); }
}

async function submissionCounts(quizIds) {
  const rows = await QuizSubmission.aggregate([
    { $match: { quizId: { $in: quizIds } } },
    { $group: { _id: '$quizId', n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [r._id.toString(), r.n]));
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
    // Time on the quiz page, from the client: clamped to 0–3 h, added to the student's study minutes.
    const durationSeconds = Math.min(MAX_QUIZ_SECONDS, Math.max(0, Number.isInteger(req.body.durationSeconds) ? req.body.durationSeconds : 0));

    // Who may submit.
    let submissionOffering = null;
    if (quiz.mode === 'teacher-led') {
      const inGrace = quiz.endedAt && Date.now() - quiz.endedAt.getTime() <= END_GRACE_MS;
      if (!quiz.isLive && !inGrace) return res.status(403).json({ error: 'This quiz is not live' });
      const enrolled = quiz.courseId && (await Course.exists({ _id: quiz.courseId, enrolledStudents: user._id }));
      if (!enrolled) return res.status(403).json({ error: 'You are not enrolled in the course for this quiz' });
      const target = await studentQuizOffering(quiz, user._id);
      if (!target.allowed) return res.status(403).json({ error: 'This quiz is not for your program/section', code: 'NOT_TARGETED' });
      submissionOffering = target.offeringId;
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
        offeringId: submissionOffering,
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
    const studyMinutesAdded = Math.round(durationSeconds / 60);
    user.totalStudyMinutes = (user.totalStudyMinutes || 0) + studyMinutesAdded;
    await user.save();

    // Weak and strong topics for the Feham AI chat (the ai-engine reads them). Never fails the submission.
    try {
      await recordQuizOutcomeMemory(user._id, quiz, score);
    } catch (memoryError) {
      console.error('Automatic quiz memory update failed:', memoryError.message);
    }

    // Live monitor updates go to the monitor room only (creator / course owner), never to other students.
    const io = req.app.get('io');
    if (io && quiz.isLive) {
      const total = await QuizSubmission.countDocuments({ quizId: quiz._id });
      const room = monitorRoom(quiz._id);
      io.to(room).emit('submission-update', {
        totalSubmissions: total, latestStudentId: req.user.sub, studentName: user.name, score, flaggedForCheating, autoSubmitted,
      });
      if (flaggedForCheating) {
        io.to(room).emit('student-flagged', { studentId: req.user.sub, studentName: user.name, blurEventCount });
      }
    }

    res.json({ score, submission, streak: user.streak, gradebookOverrideExists, studyMinutesAdded, totalStudyMinutes: user.totalStudyMinutes });
  } catch (err) { next(err); }
}

async function getResults(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Quiz not found' });
    const quiz = await Quiz.findById(req.params.id).select('title mode creatorId courseId isLive accessCode questions');
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
    if (!(await canManage(quiz, req.user.sub))) return res.status(403).json({ error: 'Not your quiz' });

    const rows = await QuizSubmission.find({ quizId: quiz._id }).populate('studentId', 'name email').lean();
    const submissions = rows
      .map((s) => ({
        _id: s._id,
        studentId: s.studentId?._id ?? null,
        studentName: s.studentId?.name || 'Deleted user',
        studentEmail: s.studentId?.email || '',
        score: s.score,
        flaggedForCheating: s.flaggedForCheating,
        blurEventCount: s.blurEventCount,
        autoSubmitted: s.autoSubmitted,
        submittedAt: s.submittedAt,
      }))
      .sort((a, b) => b.score - a.score || new Date(a.submittedAt) - new Date(b.submittedAt));
    const count = submissions.length;
    const summary = {
      count,
      averageScore: count ? Math.round(submissions.reduce((t, s) => t + s.score, 0) / count) : null,
      flaggedCount: submissions.filter((s) => s.flaggedForCheating).length,
    };
    res.json({
      quiz: { _id: quiz._id, title: quiz.title, mode: quiz.mode, isLive: quiz.isLive, questionCount: quiz.questions.length },
      summary,
      submissions,
    });
  } catch (err) { next(err); }
}

/** Teacher edits their quiz's title / questions while it is not live and nobody has answered it (spec v2 Phase 13). */
async function updateQuiz(req, res, next) {
  try {
    const quiz = await Quiz.findById(req.params.id);
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
    if (quiz.creatorId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your quiz' });
    if (quiz.isLive) return res.status(409).json({ error: 'End the live quiz before editing it', code: 'QUIZ_LIVE' });
    if (await QuizSubmission.exists({ quizId: quiz._id })) return res.status(409).json({ error: 'Students have already answered this quiz', code: 'HAS_SUBMISSIONS' });
    if (req.body.title !== undefined) {
      if (typeof req.body.title !== 'string' || !req.body.title.trim()) return res.status(400).json({ error: 'title is required' });
      quiz.title = req.body.title.trim().slice(0, 200);
    }
    if (req.body.questions !== undefined) {
      const problem = questionsError(req.body.questions);
      if (problem) return res.status(400).json({ error: problem });
      quiz.questions = req.body.questions.map((q) => ({ questionText: q.questionText.trim(), options: q.options.map((o) => o.trim()), correctOptionIndex: q.correctOptionIndex, explanation: q.explanation || '' }));
    }
    await quiz.save();
    res.json({ quiz });
  } catch (err) { next(err); }
}

/** Teacher approves their AI-generated quiz after reviewing it, so it can go live. */
async function approveQuiz(req, res, next) {
  try {
    const quiz = await Quiz.findById(req.params.id);
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
    if (quiz.creatorId.toString() !== req.user.sub) return res.status(403).json({ error: 'Not your quiz' });
    if (!quiz.aiReview?.required) return res.status(400).json({ error: 'This quiz does not need approval' });
    quiz.aiReview = { required: true, approvedAt: quiz.aiReview.approvedAt || new Date() };
    await quiz.save();
    res.json({ quiz });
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
    if (quiz.aiReview?.required && !quiz.aiReview.approvedAt) {
      return res.status(409).json({ error: 'Review and approve this AI-generated quiz before it goes live', code: 'AI_REVIEW_REQUIRED' });
    }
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

module.exports = {
  generateQuizFromAI, createQuizFromAssistant, createQuizManual, getQuiz, joinQuiz, shareQuiz, submitQuiz, getResults, goLive, endQuiz, updateQuiz, approveQuiz, uniqueAccessCode,
  listMyQuizzes, listSharedWithMe, listCourseQuizzes,
};
