/**
 * The verified LMS data a student site shows, built on the server from the database only. Students and the AI
 * never write these numbers: the renderer fills data-lms="…" slots from this snapshot and embeds it as JSON
 * (<script type="application/json" id="lms-data">). Each SiteVersion keeps the snapshot it was made with, so an
 * approved version always shows exactly the data the admin reviewed.
 *
 * Public by design (the student chooses to publish, an admin approves): name, the month they joined, quizzes they
 * created, their own quiz results, achievements derived from those, and their published blog posts. Never their
 * email, roll number, grades from courses, attendance, or anything about other students.
 */
const mongoose = require('mongoose');
const User = require('../../models/User');
const Quiz = require('../../models/Quiz');
const QuizSubmission = require('../../models/QuizSubmission');
const BlogPost = require('../../models/BlogPost');

const t = mongoose.trusted;
const MANIFEST_VERSION = 1;
const PASS_MARK = 50; // percent; a quiz attempt at or above it counts as a success
const round1 = (value) => (value == null || Number.isNaN(value) ? null : Math.round(value * 10) / 10);
const day = (date) => (date ? new Date(date).toISOString().slice(0, 10) : null);

/** First ~280 characters of a post, cut at a word boundary. */
function excerpt(body, max = 280) {
  const text = String(body || '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 40)).trim()}…`;
}

function achievementsFor(stats) {
  const all = [
    [stats.quizAttempts >= 1, 'first-quiz', 'First quiz completed', 'Completed a quiz on the platform.'],
    [stats.quizAttempts >= 10, 'ten-quizzes', '10 quizzes completed', 'Completed ten or more quizzes.'],
    [stats.quizAttempts >= 50, 'fifty-quizzes', '50 quizzes completed', 'Completed fifty or more quizzes.'],
    [stats.perfectScores >= 1, 'perfect-score', 'Perfect score', 'Scored 100% on a quiz.'],
    [stats.quizAttempts >= 3 && stats.averageScore >= 80, 'high-achiever', 'High achiever', 'An average of 80% or more over three or more quizzes.'],
    [stats.quizzesCreated >= 1, 'quiz-creator', 'Quiz creator', 'Created a quiz for practice.'],
    [stats.quizzesCreated >= 5, 'quiz-builder', 'Quiz builder', 'Created five or more quizzes.'],
    [stats.studyStreakDays >= 7, 'week-streak', '7-day study streak', 'Studied seven days in a row.'],
    [stats.studyStreakDays >= 30, 'month-streak', '30-day study streak', 'Studied thirty days in a row.'],
    [stats.studyMinutes >= 600, 'ten-hours', '10 hours of study', 'Spent ten or more hours studying on the platform.'],
    [stats.publishedPosts >= 1, 'writer', 'Published writer', 'Published a blog post.'],
  ];
  return all.filter(([earned]) => earned).map(([, id, title, description]) => ({ id, title, description }));
}

/** The verified snapshot for one student (throws if the account is gone or is not a student). */
async function buildManifest(studentId) {
  const user = await User.findById(studentId).select('name role streak totalStudyMinutes createdAt').lean();
  if (!user || user.role !== 'Student') {
    const err = new Error('Only students have a site');
    err.status = 403;
    throw err;
  }

  const [created, attempts, posts] = await Promise.all([
    Quiz.find({ creatorId: studentId }).select('title questions sourceType createdAt').sort({ createdAt: -1 }).limit(100).lean(),
    QuizSubmission.find({ studentId, flaggedForCheating: t({ $ne: true }) })
      .select('quizId score submittedAt').sort({ submittedAt: -1 }).limit(500).lean(),
    BlogPost.find({ authorId: studentId, status: 'published' }).select('title body publishedAt').sort({ publishedAt: -1 }).limit(20).lean(),
  ]);

  // Attempts by anyone on the quizzes this student made (counts and average only, never who).
  const createdIds = created.map((quiz) => quiz._id);
  const usage = createdIds.length ? await QuizSubmission.aggregate([
    { $match: { quizId: { $in: createdIds }, flaggedForCheating: { $ne: true } } },
    { $group: { _id: '$quizId', attempts: { $sum: 1 }, average: { $avg: '$score' } } },
  ]) : [];
  const usageOf = new Map(usage.map((row) => [String(row._id), row]));

  const attemptedIds = [...new Set(attempts.map((a) => String(a.quizId)))];
  const titles = attemptedIds.length
    ? new Map((await Quiz.find({ _id: t({ $in: attemptedIds }) }).select('title').lean()).map((q) => [String(q._id), q.title]))
    : new Map();

  const scores = attempts.map((a) => a.score).filter((s) => typeof s === 'number');
  const stats = {
    quizzesCreated: created.length,
    quizAttempts: scores.length,
    averageScore: scores.length ? round1(scores.reduce((sum, s) => sum + s, 0) / scores.length) : null,
    bestScore: scores.length ? Math.max(...scores) : null,
    successRate: scores.length ? round1((scores.filter((s) => s >= PASS_MARK).length / scores.length) * 100) : null,
    perfectScores: scores.filter((s) => s >= 100).length,
    studyStreakDays: user.streak || 0,
    studyMinutes: user.totalStudyMinutes || 0,
    publishedPosts: posts.length,
  };

  return {
    manifestVersion: MANIFEST_VERSION,
    generatedAt: new Date().toISOString(),
    passMark: PASS_MARK,
    student: {
      name: user.name,
      firstName: String(user.name || '').trim().split(/\s+/)[0] || '',
      memberSince: user.createdAt ? new Date(user.createdAt).toISOString().slice(0, 7) : null,
    },
    stats,
    achievements: achievementsFor(stats),
    quizzesCreated: created.slice(0, 20).map((quiz) => {
      const row = usageOf.get(String(quiz._id));
      return {
        title: quiz.title,
        questions: quiz.questions?.length || 0,
        source: quiz.sourceType,
        createdAt: day(quiz.createdAt),
        attempts: row?.attempts || 0,
        averageScore: row ? round1(row.average) : null,
      };
    }),
    recentResults: attempts.slice(0, 10).map((a) => ({
      quiz: titles.get(String(a.quizId)) || 'Quiz',
      score: a.score,
      passed: a.score >= PASS_MARK,
      date: day(a.submittedAt),
    })),
    blogs: posts.slice(0, 10).map((post) => ({
      title: post.title,
      excerpt: excerpt(post.body),
      body: String(post.body).slice(0, 4000),
      publishedAt: day(post.publishedAt),
    })),
  };
}

module.exports = { buildManifest, achievementsFor, excerpt, PASS_MARK, MANIFEST_VERSION };
