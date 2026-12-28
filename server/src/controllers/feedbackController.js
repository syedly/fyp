/**
 * Course feedback (end-of-course survey). Mounted at /api/feedback.
 * - Student: rates each of their own live courses once (5 questions, 1–5, optional comment) while feedback is open.
 * - Teacher: sees their own offerings' response counts; averages and comments only past the minimum responses.
 * - Admin: teacher-wise summary (all offerings, or their department for a coordinator); the same minimum applies.
 * Nobody but the student ever gets a response's studentId, and comments are returned without dates, shuffled.
 */
const mongoose = require('mongoose');
const crypto = require('crypto');
const CourseFeedback = require('../models/CourseFeedback');
const CourseEnrollment = require('../models/CourseEnrollment');
const CourseOffering = require('../models/CourseOffering');
const SystemSetting = require('../models/SystemSetting');
const { FEEDBACK_QUESTIONS } = require('../models/CourseFeedback');
const { getSettings } = require('../services/settings');
const { OFFERING_POP, offeringView, officeAccess, scopedOfferings } = require('../services/offeringScope');

const t = mongoose.trusted;
const LIVE = ['Planned', 'Active'];
const KEYS = FEEDBACK_QUESTIONS.map((q) => q.key);
const r2 = (n) => Math.round(n * 100) / 100;
const accessOf = (u) => officeAccess(u, ['admin.teachers.view', 'admin.reports.view'], ['dept.teachers.view', 'dept.reports.view']);
const policyOf = (s) => ({ open: s.courseFeedbackOpen !== false, minResponses: s.feedbackMinResponses || 3 });

/** Averages of a list of responses: per question, overall mean, distribution of the "overall" answer, comments. */
function summarize(responses, min) {
  const count = responses.length;
  if (count < min) return { count, locked: true };
  const averages = Object.fromEntries(KEYS.map((k) => [k, r2(responses.reduce((n, x) => n + x.ratings[k], 0) / count)]));
  const distribution = [1, 2, 3, 4, 5].map((v) => responses.filter((x) => x.ratings.overall === v).length);
  const comments = responses.map((x) => x.comment).filter(Boolean)
    .map((c) => ({ c, k: crypto.randomBytes(4).readUInt32BE() })).sort((a, b) => a.k - b.k).map((x) => x.c);
  return { count, locked: false, averages, score: r2(KEYS.reduce((n, k) => n + averages[k], 0) / KEYS.length), distribution, comments };
}

async function enrolledCounts(offeringIds) {
  const rows = await CourseEnrollment.aggregate([
    { $match: { offeringId: { $in: offeringIds.map((id) => new mongoose.Types.ObjectId(String(id))) }, status: { $in: ['Enrolled', 'Completed'] } } },
    { $group: { _id: '$offeringId', n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
}

/* ───────── Student ───────── */

async function myFeedback(req, res, next) {
  try {
    const me = req.user.sub;
    const settings = await getSettings();
    const enrolledIn = await CourseEnrollment.find({ studentId: me, status: 'Enrolled' }).distinct('offeringId');
    const offerings = await CourseOffering.find({ _id: t({ $in: enrolledIn }), status: t({ $in: LIVE }) }).populate(OFFERING_POP).sort({ offeringId: 1 }).lean();
    const mine = await CourseFeedback.find({ studentId: me, offeringId: t({ $in: offerings.map((o) => o._id) }) }).lean();
    const byOff = new Map(mine.map((f) => [String(f.offeringId), f]));
    res.json({
      ...policyOf(settings), questions: FEEDBACK_QUESTIONS,
      courses: offerings.map((o) => {
        const f = byOff.get(String(o._id));
        return { offering: offeringView(o), submitted: !!f, response: f ? { ratings: f.ratings, comment: f.comment, submittedAt: f.createdAt } : null };
      }),
    });
  } catch (err) { next(err); }
}

async function submitFeedback(req, res, next) {
  try {
    const me = req.user.sub;
    const settings = await getSettings();
    if (!policyOf(settings).open) return res.status(409).json({ error: 'Course feedback is closed right now', code: 'FEEDBACK_CLOSED' });
    const offering = await CourseOffering.findOne({ _id: req.body.offeringId, status: t({ $in: LIVE }) }).select('semesterId teacherId').lean();
    const enrolled = offering && await CourseEnrollment.exists({ offeringId: offering._id, studentId: me, status: 'Enrolled' });
    if (!enrolled) return res.status(404).json({ error: 'You can give feedback only on your own current courses' });
    const ratings = Object.fromEntries(KEYS.map((k) => [k, Number(req.body.ratings[k])]));
    try {
      const doc = await CourseFeedback.create({
        offeringId: offering._id, semesterId: offering.semesterId, teacherId: offering.teacherId || null, studentId: me,
        ratings, comment: String(req.body.comment || '').trim(),
      });
      return res.status(201).json({ ok: true, submittedAt: doc.createdAt });
    } catch (err) {
      if (err.code === 11000) return res.status(409).json({ error: 'You have already given feedback on this course', code: 'FEEDBACK_EXISTS' });
      throw err;
    }
  } catch (err) { next(err); }
}

/* ───────── Teacher ───────── */

async function teacherFeedback(req, res, next) {
  try {
    const settings = await getSettings();
    const policy = policyOf(settings);
    const offerings = await CourseOffering.find({ teacherId: req.user.sub, status: t({ $in: [...LIVE, 'Completed'] }) }).populate(OFFERING_POP).sort({ offeringId: 1 }).lean();
    const ids = offerings.map((o) => o._id);
    const [responses, enrolled] = await Promise.all([
      CourseFeedback.find({ offeringId: t({ $in: ids }) }).select('offeringId ratings comment').lean(),
      enrolledCounts(ids),
    ]);
    const rows = offerings.map((o) => {
      const own = responses.filter((r) => String(r.offeringId) === String(o._id));
      return { offering: offeringView(o), enrolled: enrolled.get(String(o._id)) || 0, ...summarize(own, policy.minResponses) };
    });
    const unlocked = responses.filter((r) => rows.some((x) => !x.locked && String(x.offering._id) === String(r.offeringId)));
    res.json({ ...policy, questions: FEEDBACK_QUESTIONS, offerings: rows, overall: summarize(unlocked, Math.max(1, policy.minResponses)) });
  } catch (err) { next(err); }
}

/* ───────── Admin ───────── */

async function adminFeedback(req, res, next) {
  try {
    const access = accessOf(req.authUser);
    if (!access.any) return res.status(403).json({ error: 'You do not have permission to view course feedback', code: 'MISSING_PERMISSION' });
    const settings = await getSettings();
    const policy = policyOf(settings);
    const offerings = (await scopedOfferings(access, req.query, [...LIVE, 'Completed'])).filter((o) => o.teacherId);
    const ids = offerings.map((o) => o._id);
    const [responses, enrolled] = await Promise.all([
      CourseFeedback.find({ offeringId: t({ $in: ids }) }).select('offeringId ratings comment').lean(),
      enrolledCounts(ids),
    ]);
    const byOff = new Map();
    for (const r of responses) { const k = String(r.offeringId); if (!byOff.has(k)) byOff.set(k, []); byOff.get(k).push(r); }

    const teachers = new Map();
    for (const o of offerings) {
      const k = String(o.teacherId._id);
      if (!teachers.has(k)) teachers.set(k, { teacher: { _id: o.teacherId._id, name: o.teacherId.name, email: o.teacherId.email }, offerings: [], pool: [] });
      const own = byOff.get(String(o._id)) || [];
      const s = summarize(own, policy.minResponses);
      const tRow = teachers.get(k);
      tRow.offerings.push({ offering: offeringView(o), enrolled: enrolled.get(String(o._id)) || 0, ...s, comments: undefined });
      if (!s.locked) tRow.pool.push(...own);
    }
    const needle = String(req.query.q || '').trim().toLowerCase();
    let list = [...teachers.values()].map((x) => {
      const responsesN = x.offerings.reduce((n, o) => n + o.count, 0);
      const enrolledN = x.offerings.reduce((n, o) => n + o.enrolled, 0);
      const s = x.pool.length ? summarize(x.pool, 1) : null;
      return {
        teacher: x.teacher, offerings: x.offerings, responses: responsesN, enrolled: enrolledN,
        responseRate: enrolledN ? Math.round((responsesN / enrolledN) * 100) : 0,
        score: s ? s.score : null, averages: s ? s.averages : null, comments: s ? s.comments.slice(0, 20) : [],
      };
    });
    if (needle) list = list.filter((x) => `${x.teacher.name} ${x.teacher.email}`.toLowerCase().includes(needle));
    const sort = req.query.sort === 'low' ? 1 : -1;
    list.sort((a, b) => (a.score === null) - (b.score === null) || sort * ((a.score ?? 0) - (b.score ?? 0)) || a.teacher.name.localeCompare(b.teacher.name));

    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 15));
    const total = list.length;
    const pages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(pages, Math.max(1, Number(req.query.page) || 1));
    const totalResponses = responses.length;
    const totalEnrolled = [...enrolled.values()].reduce((n, v) => n + v, 0);
    res.json({
      ...policy, questions: FEEDBACK_QUESTIONS,
      totals: { responses: totalResponses, enrolled: totalEnrolled, responseRate: totalEnrolled ? Math.round((totalResponses / totalEnrolled) * 100) : 0, teachers: total },
      teachers: list.slice((page - 1) * limit, page * limit), total, page, pages, limit,
    });
  } catch (err) { next(err); }
}

/** PATCH { open?, minResponses? } — admin.settings.edit (checked by the route). */
async function updateFeedbackSettings(req, res, next) {
  try {
    const set = {};
    if (req.body.open !== undefined) set.courseFeedbackOpen = req.body.open;
    if (req.body.minResponses !== undefined) set.feedbackMinResponses = req.body.minResponses;
    if (!Object.keys(set).length) return res.status(400).json({ error: 'Nothing to change' });
    await SystemSetting.findOneAndUpdate({ key: 'global' }, { $set: set }, { upsert: true, runValidators: true });
    res.json(policyOf(await getSettings()));
  } catch (err) { next(err); }
}

module.exports = { myFeedback, submitFeedback, teacherFeedback, adminFeedback, updateFeedbackSettings };
