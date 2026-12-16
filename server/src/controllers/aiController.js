/**
 * AI features (spec v2 Phase 13).
 * - Super Admin: AI settings per group and the usage log.
 * - Everyone allowed: which AI features they have; a short-lived chat token.
 * - Teacher: AI assistant drafts (generate, edit, approve, publish as a quiz or assignment, PDF).
 * - Student: My Reports, built from their real records; the AI analysis is checked against those records.
 */
const mongoose = require('mongoose');
const PDFDocument = require('pdfkit');
const AiDraft = require('../models/AiDraft');
const AiReport = require('../models/AiReport');
const AiUsage = require('../models/AiUsage');
const Assignment = require('../models/Assignment');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const Quiz = require('../models/Quiz');
const SystemSetting = require('../models/SystemSetting');
const { FEATURES, GROUP_FEATURES, policyOf, currentPolicy, allowedFeatures, aiToken, logAi } = require('../services/aiPolicy');
const { callEngine } = require('../services/aiEngineClient');
const { getSettings, invalidateSettings } = require('../services/settings');
const { studentRecord, basicAnalysis } = require('../services/studentRecord');
const { sendCsv } = require('../services/csv');

const t = (v) => mongoose.trusted(v);
const fail = (res, status, error, code) => res.status(status).json({ error, ...(code ? { code } : {}) });
const DAY = 864e5;

/* ───────── Settings and usage (Super Admin) ───────── */

async function me(req, res, next) {
  try {
    const p = await currentPolicy();
    res.json({ features: await allowedFeatures(req.authUser), publish: p.publish });
  } catch (err) { next(err); }
}

async function getPolicy(req, res, next) {
  try {
    res.json({ policy: policyOf(await getSettings()), features: FEATURES, groups: GROUP_FEATURES });
  } catch (err) { next(err); }
}

async function updatePolicy(req, res, next) {
  try {
    const current = policyOf(await getSettings());
    const next_ = { publish: req.body.publish || current.publish };
    for (const g of Object.keys(GROUP_FEATURES)) {
      const b = req.body[g] || {};
      const features = Array.isArray(b.features) ? [...new Set(b.features)] : current[g].features;
      const bad = features.find((f) => !GROUP_FEATURES[g].includes(f));
      if (bad) return fail(res, 400, `${g}: "${bad}" is not an AI feature for this group`, 'VALIDATION_ERROR');
      next_[g] = { enabled: b.enabled ?? current[g].enabled, features };
    }
    await SystemSetting.updateOne({ key: 'global' }, { $set: { aiPolicy: next_, updatedBy: req.user.sub } }, { upsert: true });
    if (typeof invalidateSettings === 'function') invalidateSettings();
    res.json({ policy: policyOf(await getSettings()) });
  } catch (err) { next(err); }
}

function usageFilter(q) {
  const f = {};
  for (const k of ['feature', 'role', 'status']) if (q[k]) f[k] = q[k];
  if (q.userId) f.userId = q.userId;
  if (q.from || q.to) {
    const range = {};
    if (q.from) range.$gte = new Date(`${q.from}T00:00:00Z`);
    if (q.to) range.$lt = new Date(new Date(`${q.to}T00:00:00Z`).getTime() + DAY);
    f.createdAt = t(range);
  }
  return f;
}

async function usage(req, res, next) {
  try {
    const f = usageFilter(req.query);
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Number(req.query.limit) || 50);
    const since = new Date(Date.now() - 30 * DAY);
    const [items, total, byFeature, byRole, byDay, topUsers] = await Promise.all([
      AiUsage.find(f).populate('userId', 'name email').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      AiUsage.countDocuments(f),
      AiUsage.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: { feature: '$feature', status: '$status' }, n: { $sum: 1 } } }]),
      AiUsage.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: '$role', n: { $sum: 1 } } }]),
      AiUsage.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, n: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
      AiUsage.aggregate([{ $match: { createdAt: { $gte: since }, status: 'ok' } }, { $group: { _id: '$userId', n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 5 },
        { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'u' } }, { $project: { n: 1, name: { $first: '$u.name' }, role: { $first: '$u.role' } } }]),
    ]);
    const features = {};
    for (const r of byFeature) {
      features[r._id.feature] ||= { ok: 0, error: 0, blocked: 0 };
      features[r._id.feature][r._id.status] = r.n;
    }
    res.json({
      items, total, page, pages: Math.max(1, Math.ceil(total / limit)),
      last30Days: { features, roles: Object.fromEntries(byRole.map((r) => [r._id, r.n])), days: byDay.map((d) => ({ day: d._id, n: d.n })), topUsers },
    });
  } catch (err) { next(err); }
}

async function usageCsv(req, res, next) {
  try {
    const items = await AiUsage.find(usageFilter(req.query)).populate('userId', 'name email').sort({ createdAt: -1 }).limit(20000).lean();
    sendCsv(res, 'ai-usage.csv', ['When', 'User', 'Email', 'Group', 'Feature', 'Action', 'Result', 'Model', 'Seconds', 'Error'],
      items.map((u) => [u.createdAt.toISOString(), u.userId?.name, u.userId?.email, u.role, u.feature, u.action, u.status, u.model || '', u.ms != null ? (u.ms / 1000).toFixed(1) : '', u.error]));
  } catch (err) { next(err); }
}

/* ───────── Chat ───────── */

/** A 15-minute token for the AI chat (the browser calls the AI engine with it). */
async function chatToken(req, res, next) {
  try {
    await logAi(req.authUser, 'chat', 'Chat session started');
    res.json({ token: aiToken(req.authUser, 'chat', 15), expiresIn: 15 * 60 });
  } catch (err) { next(err); }
}

/* ───────── Teacher assistant ───────── */

const KIND_LABEL = {
  mcq: 'MCQs', short: 'Short questions', long: 'Long questions', assignment: 'Assignment', outline: 'Lecture outline',
  'lesson-plan': 'Lesson plan', paper: 'Question paper', custom: 'Custom request',
};

async function ownOffering(teacherId, offeringId) {
  if (!offeringId) return null;
  const o = await CourseOffering.findById(offeringId).populate('catalogCourseId', 'code title').populate('programId', 'name').populate('semesterId', 'name').lean();
  if (!o) return { error: [404, 'Course offering not found'] };
  if (String(o.teacherId) !== String(teacherId)) return { error: [403, 'You can only use your own courses'] };
  return { offering: o };
}

async function generateDraft(req, res, next) {
  const started = Date.now();
  try {
    const b = req.body;
    const own = await ownOffering(req.authUser._id, b.offeringId);
    if (own?.error) return fail(res, own.error[0], own.error[1], own.error[0] === 403 ? 'FORBIDDEN' : 'NOT_FOUND');
    const o = own?.offering;
    const body = {
      kind: b.kind, topic: b.topic, instructions: b.instructions || undefined, difficulty: b.difficulty || 'medium', count: b.count || 10,
      totalMarks: b.totalMarks || undefined, minutes: b.minutes || undefined,
      subject: o ? `${o.catalogCourseId?.code} ${o.catalogCourseId?.title}` : (b.subject || undefined),
      level: o ? [o.programId?.name, o.semesterId?.name].filter(Boolean).join(', ') : (b.level || undefined),
    };
    let out;
    try {
      out = await callEngine('/assistant/generate', body, aiToken(req.authUser, 'assistant'));
    } catch (err) {
      await logAi(req.authUser, 'assistant', `${KIND_LABEL[b.kind]}: ${b.topic}`, { status: 'error', ms: Date.now() - started, error: err.message });
      throw err;
    }
    const draft = await AiDraft.create({
      teacherId: req.authUser._id, kind: b.kind, title: String(out.title || `${KIND_LABEL[b.kind]}: ${b.topic}`).slice(0, 200),
      summary: out.summary || '', difficultyAdvice: out.difficultyAdvice || '', model: out.model || null,
      request: { ...body, offeringId: o?._id || null }, items: (out.items || []).slice(0, 80),
    });
    await logAi(req.authUser, 'assistant', `${KIND_LABEL[b.kind]}: ${b.topic}`, { model: out.model || null, ms: Date.now() - started, refId: draft._id });
    res.status(201).json({ draft });
  } catch (err) { next(err); }
}

/** The teacher's own course offerings (context for generating) and LMS courses (where drafts are published). */
async function assistantOptions(req, res, next) {
  try {
    const [offerings, courses] = await Promise.all([
      CourseOffering.find({ teacherId: req.authUser._id, status: t({ $in: ['Planned', 'Active'] }) }).populate('catalogCourseId', 'code title').populate('semesterId', 'name').lean(),
      Course.find({ teacherId: req.authUser._id }).select('title').sort({ title: 1 }).lean(),
    ]);
    res.json({
      offerings: offerings.map((o) => ({ _id: o._id, label: `${o.catalogCourseId?.code || ''} ${o.catalogCourseId?.title || ''}${o.semesterId ? ` · ${o.semesterId.name}` : ''}`.trim(), lmsCourseId: o.lmsCourseId || null })),
      courses: courses.map((c) => ({ _id: c._id, title: c.title })),
      publish: (await currentPolicy()).publish,
    });
  } catch (err) { next(err); }
}

async function myDrafts(req, res, next) {
  try {
    const q = { teacherId: req.authUser._id };
    q.status = req.query.status ? req.query.status : t({ $ne: 'Discarded' });
    const items = await AiDraft.find(q).select('-items').sort({ updatedAt: -1 }).limit(200).lean();
    res.json({ items, publish: (await currentPolicy()).publish });
  } catch (err) { next(err); }
}

async function ownDraft(req, res) {
  const d = await AiDraft.findById(req.params.id);
  if (!d) { fail(res, 404, 'Draft not found'); return null; }
  if (String(d.teacherId) !== String(req.authUser._id)) { fail(res, 403, 'Not your draft', 'FORBIDDEN'); return null; }
  return d;
}

async function getDraft(req, res, next) {
  try {
    const d = await ownDraft(req, res);
    if (d) res.json({ draft: d, publish: (await currentPolicy()).publish });
  } catch (err) { next(err); }
}

function itemsError(items) {
  if (!Array.isArray(items) || !items.length) return 'items: keep at least one item';
  for (const [i, it] of items.entries()) {
    const n = i + 1;
    if (!['section', 'point', 'mcq', 'short', 'long'].includes(it?.type)) return `Item ${n}: unknown type`;
    if (typeof it.text !== 'string' || !it.text.trim()) return `Item ${n}: text is required`;
    if (it.type === 'mcq') {
      if (!Array.isArray(it.options) || it.options.length !== 4 || it.options.some((o) => typeof o !== 'string' || !o.trim())) return `Item ${n}: an MCQ needs exactly 4 options`;
      if (!Number.isInteger(it.answerIndex) || it.answerIndex < 0 || it.answerIndex > 3) return `Item ${n}: choose the correct option`;
    }
    if (it.marks != null && (typeof it.marks !== 'number' || it.marks < 0 || it.marks > 300)) return `Item ${n}: marks must be 0–300`;
  }
  return '';
}

async function updateDraft(req, res, next) {
  try {
    const d = await ownDraft(req, res);
    if (!d) return undefined;
    if (['Published', 'Discarded'].includes(d.status)) return fail(res, 409, `This draft is ${d.status.toLowerCase()}`, 'DRAFT_CLOSED');
    if (req.body.items !== undefined) {
      const bad = itemsError(req.body.items);
      if (bad) return fail(res, 400, bad, 'VALIDATION_ERROR');
      d.items = req.body.items.map((it) => ({
        type: it.type, text: it.text.trim(), options: it.type === 'mcq' ? it.options.map((o) => o.trim()) : undefined,
        answerIndex: it.type === 'mcq' ? it.answerIndex : null, answer: String(it.answer || '').slice(0, 4000), marks: it.marks ?? null,
        difficulty: ['easy', 'medium', 'hard'].includes(it.difficulty) ? it.difficulty : null,
      }));
    }
    if (req.body.title !== undefined) d.title = req.body.title;
    d.edited = true;
    // Editing an approved draft sends it back for approval.
    if (d.status === 'Approved') { d.status = 'Draft'; d.approvedAt = null; }
    await d.save();
    res.json({ draft: d });
  } catch (err) { next(err); }
}

async function setDraftStatus(req, res, next) {
  try {
    const d = await ownDraft(req, res);
    if (!d) return undefined;
    if (['Published', 'Discarded'].includes(d.status)) return fail(res, 409, `This draft is ${d.status.toLowerCase()}`, 'DRAFT_CLOSED');
    if (req.body.status === 'Approved') { d.status = 'Approved'; d.approvedAt = new Date(); }
    if (req.body.status === 'Discarded') d.status = 'Discarded';
    await d.save();
    res.json({ draft: d });
  } catch (err) { next(err); }
}

/** Publish as a quiz (its MCQs) or an assignment in one of the teacher's LMS courses. */
async function publishDraft(req, res, next) {
  try {
    const d = await ownDraft(req, res);
    if (!d) return undefined;
    if (d.status === 'Published') return fail(res, 409, 'Already published', 'DRAFT_CLOSED');
    if (d.status === 'Discarded') return fail(res, 409, 'This draft is discarded', 'DRAFT_CLOSED');
    const { publish } = await currentPolicy();
    if (publish === 'review' && d.status !== 'Approved') return fail(res, 409, 'Approve the draft after reviewing it, then publish', 'AI_REVIEW_REQUIRED');
    const course = await Course.findById(req.body.courseId).select('teacherId title').lean();
    if (!course) return fail(res, 404, 'Course not found');
    if (String(course.teacherId) !== String(req.authUser._id)) return fail(res, 403, 'You can only publish to your own courses', 'FORBIDDEN');
    let created;
    if (req.body.as === 'quiz') {
      const mcqs = d.items.filter((i) => i.type === 'mcq');
      if (!mcqs.length) return fail(res, 400, 'This draft has no MCQs to make a quiz from', 'VALIDATION_ERROR');
      const { uniqueAccessCode } = require('./quizController');
      created = await Quiz.create({
        title: d.title, accessCode: await uniqueAccessCode(), creatorId: req.authUser._id, creatorRole: 'Teacher', mode: 'teacher-led', courseId: course._id,
        sourceType: 'prompt', aiModel: d.model || 'ai-assistant',
        questions: mcqs.map((q) => ({ questionText: q.text, options: q.options, correctOptionIndex: q.answerIndex, explanation: q.answer || '' })),
        // Approved here already (or the setting is "direct").
        aiReview: { required: true, approvedAt: new Date() },
      });
    } else {
      const due = new Date(req.body.dueAt);
      if (Number.isNaN(+due) || due < new Date()) return fail(res, 400, 'dueAt must be a future date', 'VALIDATION_ERROR');
      const marks = d.items.reduce((n, i) => n + (i.marks || 0), 0);
      const description = d.items.map((i, k) => (i.type === 'section' ? `\n${i.text}\n` : `${k + 1}. ${i.text}${i.marks ? ` (${i.marks} marks)` : ''}`)).join('\n').trim();
      created = await Assignment.create({
        courseId: course._id, title: d.title, description: description.slice(0, 20000), dueAt: due,
        totalMarks: Math.min(1000, Math.max(1, Math.round(req.body.totalMarks || marks || 10))), createdBy: req.authUser._id,
      });
    }
    d.status = 'Published';
    d.published = { as: req.body.as, id: created._id, courseId: course._id, at: new Date() };
    await d.save();
    res.status(201).json({ draft: d, created: { as: req.body.as, id: created._id, accessCode: created.accessCode || null } });
  } catch (err) { next(err); }
}

async function draftPdf(req, res, next) {
  try {
    const d = await ownDraft(req, res);
    if (!d) return undefined;
    const withAnswers = req.query.answers === '1';
    const s = await getSettings();
    const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: d.title } });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${d.kind}-${String(d._id).slice(-6)}${withAnswers ? '-key' : ''}.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store');
    doc.pipe(res);
    doc.font('Helvetica-Bold').fontSize(15).fillColor('#1e2f4d').text(s.universityName, { align: 'center' });
    doc.font('Helvetica').fontSize(9).fillColor('#0f766e').text(d.request?.subject || KIND_LABEL[d.kind], { align: 'center' });
    doc.moveDown(0.6).font('Helvetica-Bold').fontSize(13).fillColor('#111827').text(d.title, { align: 'center' });
    const meta = [KIND_LABEL[d.kind], d.request?.minutes ? `Time: ${d.request.minutes} min` : null, d.items.some((i) => i.marks) ? `Total marks: ${d.items.reduce((n, i) => n + (i.marks || 0), 0)}` : null].filter(Boolean).join('   ·   ');
    doc.font('Helvetica').fontSize(9).fillColor('#6b7280').text(meta, { align: 'center' });
    doc.moveDown(0.8).fillColor('#111827');
    let q = 0;
    for (const it of d.items) {
      if (it.type === 'section') { doc.moveDown(0.4).font('Helvetica-Bold').fontSize(11).fillColor('#1e2f4d').text(it.text).fillColor('#111827'); continue; }
      if (it.type === 'point') { doc.font('Helvetica').fontSize(10).text(`•  ${it.text}`, { indent: 10 }); continue; }
      q += 1;
      doc.moveDown(0.25).font('Helvetica').fontSize(10).text(`${q}. ${it.text}${it.marks ? `   [${it.marks}]` : ''}`);
      if (it.type === 'mcq') it.options.forEach((o, k) => doc.text(`${'abcd'[k]})  ${o}${withAnswers && k === it.answerIndex ? '   ✓' : ''}`, { indent: 18 }));
      if (withAnswers && it.answer) doc.font('Helvetica-Oblique').fontSize(9).fillColor('#0f766e').text(`Answer: ${it.answer}`, { indent: 18 }).fillColor('#111827');
    }
    doc.end();
    return undefined;
  } catch (err) { return next(err); }
}

/* ───────── Student: My Reports ───────── */

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Keeps only AI statements about subjects that are really in the student's records (spec: AI must not invent). */
function checkedAnalysis(ai, rec) {
  const known = rec.subjects.map((s) => ({ s, keys: [norm(s.subject), norm(s.code)].filter(Boolean) }));
  const find = (name) => known.find(({ keys }) => keys.some((k) => k === norm(name) || (norm(name).includes(k) && k.length > 3)))?.s;
  const strengths = (ai.strengths || []).map((x) => ({ ...x, match: find(x.subject) })).filter((x) => x.match).map((x) => ({ subject: x.match.subject, reason: String(x.reason || '') }));
  const improvements = (ai.improvements || []).map((x) => ({ ...x, match: find(x.subject) })).filter((x) => x.match)
    .map((x) => ({ subject: x.match.subject, reason: String(x.reason || ''), actions: (x.actions || []).map(String).slice(0, 5) }));
  const dropped = (ai.strengths || []).length + (ai.improvements || []).length - strengths.length - improvements.length;
  return {
    summary: String(ai.summary || ''), attendance: String(ai.attendance || ''), progress: String(ai.progress || ''),
    suggestions: (ai.suggestions || []).map(String).slice(0, 6), strengths, improvements, droppedUnknownSubjects: dropped,
  };
}

async function myReport(req, res, next) {
  try {
    const rec = await studentRecord(req.authUser._id);
    if (!rec) return fail(res, 404, 'Student record not found');
    const last = await AiReport.findOne({ studentId: req.authUser._id }).sort({ createdAt: -1 }).lean();
    res.json({ record: rec, basic: basicAnalysis(rec), latest: last ? { analysis: last.analysis, createdAt: last.createdAt, model: last.model } : null, aiAllowed: (await allowedFeatures(req.authUser)).includes('reports') });
  } catch (err) { next(err); }
}

async function generateMyReport(req, res, next) {
  const started = Date.now();
  try {
    const rec = await studentRecord(req.authUser._id);
    if (!rec) return fail(res, 404, 'Student record not found');
    if (!rec.subjects.length) return fail(res, 409, 'There are no courses on your record yet, so there is nothing to analyse.', 'NO_RECORDS');
    // Only the figures go to the AI (no email or ids).
    const payload = {
      studentName: rec.student.name.split(' ')[0], program: rec.student.program || undefined, semester: rec.student.semester || undefined,
      cgpa: rec.cgpa ?? undefined, gpa: rec.gpa ?? undefined, attendancePercent: rec.attendance.percent ?? undefined, attendanceThreshold: rec.attendance.threshold,
      quizAverage: rec.quizAverage ?? undefined, assignmentAverage: rec.assignmentAverage ?? undefined,
      subjects: rec.subjects.slice(0, 40).map((s) => ({
        subject: s.subject, attendance: s.attendance ?? undefined, quizAverage: s.quizAverage ?? undefined, assignmentAverage: s.assignmentAverage ?? undefined,
        examPercent: s.result?.percentage ?? s.examPercent ?? undefined, grade: s.result?.grade || undefined,
      })),
      semesters: rec.semesters.slice(-10),
    };
    let out;
    try {
      out = await callEngine('/reports/student', payload, aiToken(req.authUser, 'reports'));
    } catch (err) {
      await logAi(req.authUser, 'reports', 'My Reports analysis', { status: 'error', ms: Date.now() - started, error: err.message });
      throw err;
    }
    const analysis = checkedAnalysis(out, rec);
    const saved = await AiReport.create({ studentId: req.authUser._id, data: payload, analysis, model: out.model || null });
    await logAi(req.authUser, 'reports', 'My Reports analysis', { model: out.model || null, ms: Date.now() - started, refId: saved._id });
    res.status(201).json({ analysis, createdAt: saved.createdAt, model: saved.model, record: rec, basic: basicAnalysis(rec) });
  } catch (err) { next(err); }
}

module.exports = {
  me, getPolicy, updatePolicy, usage, usageCsv, chatToken, generateDraft, assistantOptions, myDrafts, getDraft, updateDraft, setDraftStatus, publishDraft, draftPdf,
  myReport, generateMyReport, checkedAnalysis,
};
