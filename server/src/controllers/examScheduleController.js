const mongoose = require('mongoose');
const ExamSchedule = require('../models/ExamSchedule');
const AcademicSession = require('../models/AcademicSession');
const AcademicFaculty = require('../models/AcademicFaculty');
const Department = require('../models/Department');
const DegreeProgram = require('../models/DegreeProgram');
const ClassSection = require('../models/ClassSection');
const User = require('../models/User');
const svc = require('../services/examSchedules');
const { notify } = require('../services/notify');
const { calendarChanged } = require('../services/calendarBus');
const { syncTerms } = require('../services/missedClasses');
const Semester = require('../models/Semester');

const t = mongoose.trusted;
const fail = (res, status, error, code = 'VALIDATION_ERROR') => res.status(status).json({ error, code });
const day = (v) => { const d = new Date(v); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); };

const withPhase = (s) => ({ ...s, phase: svc.phaseOf(s) });

/** GET /exam-schedules — role-filtered: students and teachers get the Published schedules that apply to them. */
async function list(req, res, next) {
  try {
    const me = req.authUser;
    const rows = await svc.visibleFor(me, { sessionId: req.query.sessionId, type: req.query.type, status: req.query.status });
    let items = rows.map(withPhase);
    if (req.query.phase) items = items.filter((s) => s.phase === req.query.phase);
    res.json({ items, canManage: me.role === 'Admin' && require('../constants/permissions').hasPermission(me, 'exam.schedule.manage') });
  } catch (err) { next(err); }
}

/** Checks the structure ids a schedule points at (they must exist and agree with each other). */
async function checkScope(body) {
  const lvl = body.scope?.level || 'university';
  // An id without its level would otherwise make a schedule for the whole university.
  if (body.scope && !body.scope.level && ['facultyId', 'departmentId', 'programId', 'sectionId'].some((f) => body.scope[f])) return { error: 'Choose whom this schedule is for: the level is missing' };
  const sc = { level: lvl, facultyId: null, departmentId: null, programId: null, sectionId: null };
  const pick = { faculty: 'facultyId', department: 'departmentId', program: 'programId', class: 'sectionId' }[lvl];
  if (pick) {
    const idv = body.scope?.[pick];
    if (!idv) return { error: `Choose the ${lvl} this schedule is for` };
    const Model = { facultyId: AcademicFaculty, departmentId: Department, programId: DegreeProgram, sectionId: ClassSection }[pick];
    if (!(await Model.exists({ _id: idv }))) return { error: `That ${lvl} does not exist` };
    sc[pick] = idv;
  }
  return { scope: sc };
}

async function fieldsFrom(body) {
  const f = {};
  for (const k of ['type', 'title', 'description', 'instructions', 'shift']) if (body[k] !== undefined) f[k] = typeof body[k] === 'string' ? body[k].trim() : body[k];
  if (body.sessionId) {
    if (!(await AcademicSession.exists({ _id: body.sessionId }))) return { error: 'That term does not exist' };
    f.sessionId = body.sessionId;
  }
  if (body.startDate) f.startDate = day(body.startDate);
  if (body.endDate) f.endDate = day(body.endDate);
  if (body.announcementDate !== undefined) f.announcementDate = body.announcementDate ? day(body.announcementDate) : null;
  if (body.scope) { const r = await checkScope(body); if (r.error) return r; f.scope = r.scope; }
  return { fields: f };
}

/** Exam dates move the teaching weeks: writes them to the term and brings its classes, holidays and makeups in step. */
async function applyToTerm(req, doc) {
  await svc.mirrorToSemester(doc);
  await syncTerms({ io: req.app.get('io'), semesterIds: await Semester.find({ sessionId: doc.sessionId }).distinct('_id') });
  calendarChanged(req);
}

/** Another published schedule of the same type, term, shift and scope that overlaps these dates: a duplicate window. */
async function overlapping(doc) {
  const sc = doc.scope || {};
  return ExamSchedule.findOne({
    _id: t({ $ne: doc._id }), sessionId: doc.sessionId, type: doc.type, shift: doc.shift, status: t({ $ne: 'Cancelled' }),
    'scope.level': sc.level || 'university', 'scope.facultyId': sc.facultyId || null, 'scope.departmentId': sc.departmentId || null,
    'scope.programId': sc.programId || null, 'scope.sectionId': sc.sectionId || null,
    startDate: t({ $lte: doc.endDate }), endDate: t({ $gte: doc.startDate }),
  }).select('title').lean();
}

async function create(req, res, next) {
  try {
    const r = await fieldsFrom(req.body);
    if (r.error) return fail(res, 400, r.error);
    if (!r.fields.sessionId || !r.fields.type || !r.fields.title || !r.fields.startDate || !r.fields.endDate) return fail(res, 400, 'Term, type, title and the start and end dates are required');
    const doc = new ExamSchedule({ ...r.fields, scope: r.fields.scope || { level: 'university' }, createdBy: req.user.sub, updatedBy: req.user.sub, status: 'Draft' });
    await doc.validate();
    const early = await svc.tooEarly(doc);
    if (early) return fail(res, 400, early, 'EXAMS_TOO_EARLY');
    const dup = await overlapping(doc);
    if (dup) return fail(res, 409, `"${dup.title}" already covers these dates for the same term, type and audience`, 'DUPLICATE');
    await doc.save();
    res.status(201).json({ item: doc });
  } catch (err) {
    if (err.name === 'ValidationError') return fail(res, 400, Object.values(err.errors)[0]?.message || 'Invalid schedule');
    next(err);
  }
}

async function update(req, res, next) {
  try {
    const doc = await ExamSchedule.findById(req.params.id);
    if (!doc) return fail(res, 404, 'Schedule not found', 'NOT_FOUND');
    if (doc.status === 'Cancelled') return fail(res, 409, 'A cancelled schedule is kept as it is', 'INVALID_STATE');
    if (svc.phaseOf(doc) === 'Completed') return fail(res, 409, 'A completed schedule is kept in the history and cannot be changed', 'INVALID_STATE');
    const r = await fieldsFrom(req.body);
    if (r.error) return fail(res, 400, r.error);
    const told = (d) => [d.title, d.startDate?.getTime(), d.endDate?.getTime(), d.shift, d.instructions, JSON.stringify(d.scope)].join('|');
    const before = told(doc);
    Object.assign(doc, r.fields, { updatedBy: req.user.sub });
    await doc.validate();
    const early = await svc.tooEarly(doc);
    if (early) return fail(res, 400, early, 'EXAMS_TOO_EARLY');
    const dup = await overlapping(doc);
    if (dup) return fail(res, 409, `"${dup.title}" already covers these dates for the same term, type and audience`, 'DUPLICATE');
    await doc.save();
    let notified = 0;
    if (doc.status === 'Published') {
      await applyToTerm(req, doc);
      if (told(doc) !== before) notified = await announce(req, doc, 'changed').catch(() => 0);
    }
    res.json({ item: doc, notified });
  } catch (err) {
    if (err.name === 'ValidationError') return fail(res, 400, Object.values(err.errors)[0]?.message || 'Invalid schedule');
    next(err);
  }
}

/** Tells the people a schedule applies to (bell + live). */
async function announce(req, doc, verb = '') {
  const students = await User.find({ role: 'Student', status: 'Active' }).select('sectionId programId role').lean();
  const teachers = await User.find({ role: 'Teacher', status: 'Active' }).select('_id role').lean();
  const ids = [];
  for (const u of [...students, ...teachers]) {
    const places = await svc.audienceOf(u);
    if (svc.appliesTo(doc, places)) ids.push(u._id);
  }
  const when = `${doc.startDate.toISOString().slice(0, 10)} to ${doc.endDate.toISOString().slice(0, 10)}`;
  return notify(req.app.get('io'), ids, { type: 'exam', title: `${doc.type} exams${verb ? ` ${verb}` : ''}: ${doc.title}`, body: when, link: '/calendar' });
}

async function publish(req, res, next) {
  try {
    const doc = await ExamSchedule.findById(req.params.id);
    if (!doc) return fail(res, 404, 'Schedule not found', 'NOT_FOUND');
    if (doc.status === 'Cancelled') return fail(res, 409, 'A cancelled schedule cannot be published', 'INVALID_STATE');
    if (doc.status === 'Published') return fail(res, 409, 'Already published', 'INVALID_STATE');
    const early = await svc.tooEarly(doc); // the term's dates may have changed since the draft
    if (early) return fail(res, 409, early, 'EXAMS_TOO_EARLY');
    doc.status = 'Published'; doc.publishedAt = new Date(); doc.updatedBy = req.user.sub;
    await doc.save();
    await applyToTerm(req, doc);
    const notified = await announce(req, doc).catch(() => 0);
    res.json({ item: doc, notified });
  } catch (err) { next(err); }
}

async function cancel(req, res, next) {
  try {
    const doc = await ExamSchedule.findById(req.params.id);
    if (!doc) return fail(res, 404, 'Schedule not found', 'NOT_FOUND');
    if (doc.status === 'Cancelled') return fail(res, 409, 'Already cancelled', 'INVALID_STATE');
    if (svc.phaseOf(doc) === 'Completed') return fail(res, 409, 'A completed schedule is kept in the history', 'INVALID_STATE');
    doc.status = 'Cancelled'; doc.cancelledAt = new Date(); doc.cancelReason = String(req.body?.reason || '').slice(0, 300); doc.updatedBy = req.user.sub;
    await doc.save();
    calendarChanged(req);
    res.json({ item: doc });
  } catch (err) { next(err); }
}

/** Only a Draft that was never published is removed; everything else is kept (cancel it instead). */
async function remove(req, res, next) {
  try {
    const doc = await ExamSchedule.findById(req.params.id);
    if (!doc) return fail(res, 404, 'Schedule not found', 'NOT_FOUND');
    if (doc.status !== 'Draft' || doc.publishedAt) return fail(res, 409, 'Published schedules are kept in the history — cancel it instead', 'INVALID_STATE');
    await doc.deleteOne();
    res.json({ ok: true });
  } catch (err) { next(err); }
}

module.exports = { list, create, update, publish, cancel, remove };
