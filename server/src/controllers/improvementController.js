const mongoose = require('mongoose');
const ImprovementRequest = require('../models/ImprovementRequest');
const User = require('../models/User');
const svc = require('../services/improvements');
const { notify, officeStaff } = require('../services/notify');

const t = mongoose.trusted;
const fail = (res, status, error, code = 'VALIDATION_ERROR') => res.status(status).json({ error, code });
const send = (res, next) => (err) => (err.status ? fail(res, err.status, err.message, err.code) : next(err));

/** GET /improvements/eligible — the student's subjects and whether each can be improved now. */
async function eligible(req, res, next) {
  try { res.json(await svc.eligibleFor(req.user.sub)); } catch (err) { next(err); }
}

async function mine(req, res, next) {
  try {
    const items = await ImprovementRequest.find({ studentId: req.user.sub }).sort({ createdAt: -1 })
      .populate('improvementSessionId', 'name').populate('scheduleId', 'title startDate endDate').lean();
    res.json({ items });
  } catch (err) { next(err); }
}

async function submit(req, res, next) {
  try {
    const item = await svc.submit(req.user.sub, req.body.resultId);
    const staff = await officeStaff('Examination', 'exam.improvement.manage');
    await notify(req.app.get('io'), staff, { type: 'exam', title: 'New improvement request', body: `${item.rollNumber || 'A student'}: ${item.courseCode} ${item.courseTitle}`, link: '/admin/teaching?tab=exams' });
    res.status(201).json({ item });
  } catch (err) { send(res, next)(err); }
}

async function cancelMine(req, res, next) {
  try {
    const item = await ImprovementRequest.findOne({ _id: req.params.id, studentId: req.user.sub });
    if (!item) return fail(res, 404, 'Request not found', 'NOT_FOUND');
    if (item.status !== 'Pending') return fail(res, 409, 'Only a pending request can be withdrawn', 'INVALID_STATE');
    item.status = 'Cancelled';
    await item.save();
    res.json({ item });
  } catch (err) { next(err); }
}

/** Office: list with filters. */
async function list(req, res, next) {
  try {
    const q = {};
    if (req.query.status) q.status = req.query.status;
    if (req.query.sessionId) q.improvementSessionId = req.query.sessionId;
    if (req.query.search) q.rollNumber = t(new RegExp(String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
    const items = await ImprovementRequest.find(q).sort({ createdAt: -1 }).limit(500)
      .populate('studentId', 'name email').populate('improvementSessionId', 'name').populate('programId', 'code').lean();
    res.json({ items });
  } catch (err) { next(err); }
}

async function decide(req, res, next, approve) {
  try {
    const item = await ImprovementRequest.findById(req.params.id);
    if (!item) return fail(res, 404, 'Request not found', 'NOT_FOUND');
    if (item.status !== 'Pending') return fail(res, 409, `This request is already ${item.status.toLowerCase()}`, 'INVALID_STATE');
    const reason = String(req.body?.reason || '').trim();
    if (!approve && reason.length < 3) return fail(res, 400, 'Give a reason for rejecting the request');
    item.status = approve ? 'Approved' : 'Rejected';
    item.decidedBy = req.user.sub; item.decidedAt = new Date(); item.decisionReason = reason;
    await item.save();
    await notify(req.app.get('io'), [item.studentId], {
      type: 'exam', title: `Improvement request ${approve ? 'approved' : 'rejected'}: ${item.courseCode}`,
      body: approve ? 'You are registered for the improvement exam.' : reason, link: '/student/exams',
    });
    res.json({ item });
  } catch (err) { next(err); }
}

const approve = (req, res, next) => decide(req, res, next, true);
const reject = (req, res, next) => decide(req, res, next, false);

async function recordResult(req, res, next) {
  try {
    const item = await ImprovementRequest.findById(req.params.id);
    if (!item) return fail(res, 404, 'Request not found', 'NOT_FOUND');
    const { request } = await svc.recordResult(item, req.body || {}, req.user.sub);
    await notify(req.app.get('io'), [request.studentId], {
      type: 'exam', title: `Improvement result: ${request.courseCode} — ${request.result.grade}`,
      body: request.finalStatus === 'Improved' ? 'Your grade improved.' : 'Your grade did not improve; the university policy decides which attempt counts.', link: '/student/exams',
    });
    res.json({ item: request });
  } catch (err) { send(res, next)(err); }
}

module.exports = { eligible, mine, submit, cancelMine, list, approve, reject, recordResult };
