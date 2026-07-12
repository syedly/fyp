const Quiz = require('../models/Quiz');
const QuizSubmission = require('../models/QuizSubmission');
const GradebookEntry = require('../models/GradebookEntry');
const User = require('../models/User');
const { scoreSubmission } = require('../services/scoring');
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

async function generateQuizFromAI(req, res, next) {
  try {
    const { sourceType, courseId, url, youtubeUrl, prompt, difficulty = 'medium', numQuestions = 10, mode } = req.body;
    const accessToken = req.headers.authorization?.split(' ')[1];

    let aiBody = { difficulty, num_questions: numQuestions };
    if (sourceType === 'url') aiBody.url = url;
    if (sourceType === 'youtube') aiBody.youtube_url = youtubeUrl;
    if (sourceType === 'prompt') aiBody.prompt = prompt;

    const aiResult = await generateQuiz({ sourceType, accessToken, body: aiBody });

    const quizMode = req.user.role === 'Teacher' ? 'teacher-led' : 'peer-to-peer';
    const accessCode = quizMode === 'teacher-led' ? await uniqueAccessCode() : undefined;

    const quiz = await Quiz.create({
      title: aiResult.quizTitle,
      accessCode,
      creatorId: req.user.sub,
      creatorRole: req.user.role,
      mode: mode || quizMode,
      courseId: courseId || null,
      sourceType,
      questions: aiResult.questions,
    });
    res.status(201).json({ quiz });
  } catch (err) { next(err); }
}

async function createQuizManual(req, res, next) {
  try {
    const { title, courseId, questions, mode } = req.body;
    const accessCode = await uniqueAccessCode();
    const quiz = await Quiz.create({
      title,
      accessCode,
      creatorId: req.user.sub,
      creatorRole: req.user.role,
      mode: mode || 'teacher-led',
      courseId: courseId || null,
      sourceType: 'manual',
      questions,
    });
    res.status(201).json({ quiz });
  } catch (err) { next(err); }
}

async function getQuiz(req, res, next) {
  try {
    const quiz = await Quiz.findById(req.params.id);
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });

    // Strip correct answers for students viewing an unsubmitted quiz
    const isCreator = quiz.creatorId.toString() === req.user.sub;
    const isStudent = req.user.role === 'Student';

    if (isStudent && !isCreator) {
      const hasSubmitted = await QuizSubmission.exists({ quizId: quiz._id, studentId: req.user.sub });
      if (!hasSubmitted) {
        const stripped = quiz.toObject();
        stripped.questions = stripped.questions.map(q => {
          const { correctOptionIndex, ...rest } = q;
          return rest;
        });
        return res.json({ quiz: stripped });
      }
    }
    res.json({ quiz });
  } catch (err) { next(err); }
}

async function joinQuiz(req, res, next) {
  try {
    const { accessCode } = req.body;
    const quiz = await Quiz.findOne({ accessCode, isLive: true });
    if (!quiz) return res.status(404).json({ error: 'No live quiz with that code' });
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
    const quiz = await Quiz.findById(req.params.id);
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });

    const { answers, blurEventCount = 0, autoSubmitted = false } = req.body;
    const score = scoreSubmission(quiz, answers);
    const flaggedForCheating = blurEventCount >= BLUR_FLAG_THRESHOLD;

    const submission = await QuizSubmission.create({
      quizId: quiz._id,
      studentId: req.user.sub,
      answers,
      score,
      flaggedForCheating,
      blurEventCount,
      autoSubmitted,
    });

    // Gradebook sync for teacher-led quizzes
    if (quiz.mode === 'teacher-led' && quiz.courseId) {
      const existing = await GradebookEntry.findOne({ quizId: quiz._id, studentId: req.user.sub });
      if (!existing) {
        await GradebookEntry.create({ courseId: quiz.courseId, studentId: req.user.sub, quizId: quiz._id, score, source: 'auto' });
      } else if (existing.source !== 'manual-override') {
        existing.score = score;
        existing.updatedAt = new Date();
        await existing.save();
      }
    }

    // Leaderboard streak update
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const user = await User.findById(req.user.sub);
    const lastStreak = user.streak;
    user.streak = lastStreak + 1;
    await user.save();

    const io = req.app.get('io');
    if (io && quiz.isLive) {
      const total = await QuizSubmission.countDocuments({ quizId: quiz._id });
      io.to(`quiz:${quiz._id}`).emit('submission-update', { totalSubmissions: total, latestStudentId: req.user.sub });
      if (flaggedForCheating) {
        io.to(`quiz:${quiz._id}`).emit('student-flagged', { studentId: req.user.sub, blurEventCount });
      }
    }

    res.json({ score, submission });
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
    quiz.isLive = true;
    await quiz.save();
    res.json({ quiz });
  } catch (err) { next(err); }
}

module.exports = { generateQuizFromAI, createQuizManual, getQuiz, joinQuiz, shareQuiz, submitQuiz, getResults, goLive };
