/**
 * University calendar: one feed for every dashboard calendar.
 * Sources: CalendarEvent (made by authorised admins) and semester dates (start / end, midterm and final exam weeks,
 * holidays, exam preparation days). Only CalendarEvent rows are edited here; semester dates are edited on the
 * Semesters page. The old System Settings event list was moved here once (services/calendarImport).
 */
const mongoose = require('mongoose');
const CalendarEvent = require('../models/CalendarEvent');
const Semester = require('../models/Semester');
const User = require('../models/User');
const { notify } = require('../services/notify');
const { calendarChanged } = require('../services/calendarBus');
const { termPlan } = require('../services/termPlan');
const { hasPermission } = require('../constants/permissions');
const examSvc = require('../services/examSchedules');

const t = mongoose.trusted;
const DAY = 24 * 60 * 60 * 1000;
const fail = (res, status, error, code) => res.status(status).json({ error, code });

const isoDay = (d) => new Date(d).toISOString().slice(0, 10);
const dayUTC = (v) => { const d = new Date(v); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); };

/** Which audiences a signed-in user sees. */
function audiencesFor(role) {
  if (role === 'Student') return ['All', 'Students'];
  if (role === 'Teacher') return ['All', 'Teachers'];
  return CalendarEvent.AUDIENCES; // admins and staff see everything
}

function view(e, canEdit) {
  return {
    _id: e._id, source: 'event', title: e.title, description: e.description || '', type: e.type,
    start: isoDay(e.startDate), end: isoDay(e.endDate), startTime: e.startTime || '', endTime: e.endTime || '',
    location: e.location || '', audience: e.audience, editable: canEdit, updatedAt: e.updatedAt,
  };
}

/** Semester dates as read-only events. */
function semesterEvents(s, scheduled = { Midterm: false, Final: false }) {
  const out = [];
  const add = (key, title, type, start, end = start, description = '') => out.push({
    _id: `sem-${s._id}-${key}`, source: 'semester', title, description, type, start: isoDay(start), end: isoDay(end || start),
    startTime: '', endTime: '', location: '', audience: 'All', editable: false,
  });
  add('start', `${s.name} begins`, 'Semester Start', s.startDate, s.startDate, `Classes start (week 1 of ${s.totalWeeks || 14}).`);
  add('end', `${s.name} ends`, 'Semester End', s.endDate, s.endDate, 'Last day of the semester.');
  // Exam weeks: the term's own dates, or the week planned after class 7 and class 14 until the office sets them.
  const plan = termPlan(s);
  const exam = (key, label, type, x, after) => add(key, `${label} examinations${x.planned ? ' (planned)' : ''} · ${s.name}`, type, x.start, x.end,
    x.planned ? `Planned week after class ${after}; the examination office will confirm the dates.` : `${label} exam week, after class ${after}. Check your exam schedule for papers and rooms.`);
  if (!scheduled.Midterm) exam('mid', 'Midterm', 'Midterm Exam', plan.mid, plan.half);
  if (!scheduled.Final) exam('final', 'Final', 'Final Exam', plan.final, plan.total);
  (s.holidays || []).forEach((h, i) => add(`hol${i}`, h.name || 'Holiday', 'Holiday', h.date, h.date, 'University holiday: no classes.'));
  (s.prepDays || []).forEach((h, i) => add(`prep${i}`, h.name || 'Exam preparation', 'Holiday', h.date, h.date, 'Exam preparation day: no regular classes.'));
  return out;
}

/** GET /calendar/events?from=YYYY-MM-DD&to=YYYY-MM-DD (defaults: last month to three months ahead). */
async function listEvents(req, res, next) {
  try {
    const now = dayUTC(new Date());
    const from = req.query.from ? dayUTC(req.query.from) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    let to = req.query.to ? dayUTC(req.query.to) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 3, 0));
    if (to < from) return fail(res, 400, '"to" is before "from"', 'VALIDATION_ERROR');
    if (to - from > 400 * DAY) to = new Date(from.getTime() + 400 * DAY);
    const role = req.authUser?.role || req.user.role;
    const canEdit = hasPermission(req.authUser, 'admin.calendar.manage');

    // Independent reads run together (each round trip to the database costs ~75 ms).
    const [events, semesters, schedules] = await Promise.all([
      CalendarEvent.find({ startDate: t({ $lte: to }), endDate: t({ $gte: from }), audience: t({ $in: audiencesFor(role) }) }).sort({ startDate: 1 }).lean(),
      Semester.find({ startDate: t({ $lte: new Date(to.getTime() + 200 * DAY) }), endDate: t({ $gte: new Date(from.getTime() - 200 * DAY) }), status: t({ $ne: 'Archived' }) }).lean(),
      examSvc.visibleFor(req.authUser, {}),
    ]);
    // Exam periods come from the exam schedules, filtered to what applies to this person. Where a term has a published
    // Midterm/Final schedule the Semester's own exam-week dates are not shown again (no duplicates).
    const sessionIds = [...new Set(semesters.map((s) => String(s.sessionId)).filter(Boolean))];
    const [midSet, finSet] = await Promise.all([examSvc.hasPublished(sessionIds, 'Midterm'), examSvc.hasPublished(sessionIds, 'Final')]);
    const examEvents = schedules
      .filter((x) => x.status === 'Published' && x.startDate <= new Date(to.getTime() + DAY - 1) && x.endDate >= from)
      .map((x) => ({
        _id: `exam-${x._id}`, source: 'exam', title: x.title, type: `${x.type} Exam`, start: isoDay(x.startDate), end: isoDay(x.endDate),
        description: [x.description, x.instructions].filter(Boolean).join(' · '), startTime: '', endTime: '', location: '',
        audience: x.shift === 'All' ? 'All' : x.shift, editable: false,
      }));
    const inRange = (e) => e.start <= isoDay(to) && e.end >= isoDay(from);
    const items = [...events.map((e) => view(e, canEdit)), ...semesters.flatMap((s) => semesterEvents(s, { Midterm: midSet.has(String(s.sessionId)), Final: finSet.has(String(s.sessionId)) })), ...examEvents]
      .filter(inRange)
      .sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
    res.json({ from: isoDay(from), to: isoDay(to), items, canEdit, types: CalendarEvent.EVENT_TYPES, audiences: CalendarEvent.AUDIENCES });
  } catch (err) { next(err); }
}

function fieldsFrom(body, existing = null) {
  const f = {};
  for (const k of ['title', 'description', 'type', 'startTime', 'endTime', 'location', 'audience']) if (body[k] !== undefined) f[k] = typeof body[k] === 'string' ? body[k].trim() : body[k];
  if (body.startDate) f.startDate = dayUTC(body.startDate);
  if (body.endDate !== undefined) f.endDate = body.endDate ? dayUTC(body.endDate) : (f.startDate || existing?.startDate);
  if (f.startDate && !f.endDate && !existing) f.endDate = f.startDate;
  return f;
}

/** Tells the event's audience (bell + live) when the admin ticks "notify". */
async function announce(req, e, verb) {
  const roles = { All: ['Student', 'Teacher', 'Admin'], Students: ['Student'], Teachers: ['Teacher'], Staff: ['Admin'] }[e.audience] || [];
  const ids = await User.find({ role: t({ $in: roles }), status: 'Active' }).distinct('_id');
  const when = e.start === e.end ? e.start : `${e.start} to ${e.end}`;
  return notify(req.app.get('io'), ids, { type: 'calendar', title: `${verb}: ${e.title}`, body: `${e.type} · ${when}${e.location ? ` · ${e.location}` : ''}`, link: '/calendar' });
}

async function createEvent(req, res, next) {
  try {
    const item = await CalendarEvent.create({ ...fieldsFrom(req.body), createdBy: req.user.sub, updatedBy: req.user.sub });
    const out = view(item.toObject(), true);
    calendarChanged(req, { action: 'created', item: out });
    const notified = req.body.notify ? await announce(req, out, 'New calendar event') : 0;
    res.status(201).json({ item: out, notified });
  } catch (err) {
    if (err.name === 'ValidationError') return fail(res, 400, Object.values(err.errors)[0]?.message || 'Invalid event', 'VALIDATION_ERROR');
    next(err);
  }
}

async function updateEvent(req, res, next) {
  try {
    const item = await CalendarEvent.findById(req.params.id);
    if (!item) return fail(res, 404, 'Event not found', 'NOT_FOUND');
    Object.assign(item, fieldsFrom(req.body, item), { updatedBy: req.user.sub });
    await item.save();
    const out = view(item.toObject(), true);
    calendarChanged(req, { action: 'updated', item: out });
    const notified = req.body.notify ? await announce(req, out, 'Calendar event updated') : 0;
    res.json({ item: out, notified });
  } catch (err) {
    if (err.name === 'ValidationError') return fail(res, 400, Object.values(err.errors)[0]?.message || 'Invalid event', 'VALIDATION_ERROR');
    next(err);
  }
}

async function deleteEvent(req, res, next) {
  try {
    const item = await CalendarEvent.findByIdAndDelete(req.params.id);
    if (!item) return fail(res, 404, 'Event not found', 'NOT_FOUND');
    calendarChanged(req, { action: 'deleted', id: String(item._id) });
    res.json({ ok: true });
  } catch (err) { next(err); }
}

module.exports = { listEvents, createEvent, updateEvent, deleteEvent, audiencesFor };
