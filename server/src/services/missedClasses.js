/**
 * Classes that are not held, and the makeup classes that replace them.
 *
 * syncTerm() compares the 14 dates of every published class with the term's holidays: a class that falls on one becomes
 * a MissedClass ("Makeup Required") and its teacher and students are told; when the holiday is taken back the class is
 * restored. It is safe to run any number of times and runs after every change of a term, a holiday or the timetable,
 * and hourly. The office can also cancel one class (cancelClass). Finished terms are never touched.
 */
const mongoose = require('mongoose');
const MissedClass = require('../models/MissedClass');
const MakeupSession = require('../models/MakeupSession');
const ClassSchedule = require('../models/ClassSchedule');
const ClassAttendance = require('../models/ClassAttendance');
const CourseOffering = require('../models/CourseOffering');
const CourseEnrollment = require('../models/CourseEnrollment');
const MergedClass = require('../models/MergedClass');
const Semester = require('../models/Semester');
const CalendarEvent = require('../models/CalendarEvent');
const { notify } = require('./notify');
const { calendarChanged } = require('./calendarBus');
const { classDates, closedDay, blockedDay, weekOf, termPlan, dayDate, isoDay, DAY_MS } = require('./termPlan');
const { clock } = require('../constants/timetable');

const t = mongoose.trusted;
const LIVE_TERM = ['Upcoming', 'Active'];
const LIVE_OFFERING = ['Planned', 'Active'];
const notRestored = () => t({ $ne: 'Restored' });
const MAX_HOLIDAY_DAYS = 60;
const nice = (d) => new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const labelOf = (o) => `${o?.catalogCourseId?.code || ''} ${o?.catalogCourseId?.title || ''}`.trim() || 'Course';
const busOf = (io) => ({ app: { get: () => io } });

/* ───────── Who a class belongs to ───────── */

/** These offerings plus every offering taught together with them (active merged classes): Map id -> [ids of its class]. */
async function classGroups(offeringIds) {
  const ids = [...new Set(offeringIds.map(String))];
  const out = new Map(ids.map((id) => [id, [id]]));
  if (!ids.length) return out;
  const merged = await MergedClass.find({ courseOfferingIds: t({ $in: ids }), status: 'Active' }).select('courseOfferingIds').lean();
  for (const m of merged) {
    const members = m.courseOfferingIds.map(String);
    for (const id of members) if (out.has(id)) out.set(id, members);
  }
  return out;
}
/** Flat list of the same: every offering whose makeup classes concern the given ones. */
const groupIds = async (offeringIds) => [...new Set([...(await classGroups(offeringIds)).values()].flat())];

/** Teachers and enrolled students of the classes: Map offeringId -> { teachers, students }. */
async function peopleOf(offeringIds) {
  const groups = await classGroups(offeringIds);
  const all = [...new Set([...groups.values()].flat())];
  const [offerings, merged, enrolled] = await Promise.all([
    CourseOffering.find({ _id: t({ $in: all }) }).select('teacherId').lean(),
    MergedClass.find({ courseOfferingIds: t({ $in: all }), status: 'Active' }).select('courseOfferingIds teacherIds').lean(),
    CourseEnrollment.find({ offeringId: t({ $in: all }), status: 'Enrolled' }).select('offeringId studentId').lean(),
  ]);
  const out = new Map();
  for (const [id, members] of groups) {
    const mine = new Set(members);
    const co = merged.filter((m) => m.courseOfferingIds.some((x) => mine.has(String(x)))).flatMap((m) => m.teacherIds || []);
    out.set(id, {
      teachers: [...new Set([...offerings.filter((o) => mine.has(String(o._id))).map((o) => o.teacherId), ...co].filter(Boolean).map(String))],
      students: [...new Set(enrolled.filter((e) => mine.has(String(e.offeringId))).map((e) => String(e.studentId)))],
    });
  }
  return out;
}

/** One notification per person with all of their lines; people with the same lines are written together. */
async function tell(io, lines, { title, tail = '' }) {
  const people = await peopleOf(lines.map((l) => l.offeringId));
  const by = new Map();
  for (const l of lines) {
    const p = people.get(String(l.offeringId)) || { teachers: [], students: [] };
    for (const [role, ids] of [['teacher', p.teachers], ['student', p.students]]) {
      for (const id of ids) {
        const k = `${role}|${id}`;
        if (!by.has(k)) by.set(k, []);
        by.get(k).push(l.text);
      }
    }
  }
  const groups = new Map();
  for (const [k, texts] of by) {
    const [role, id] = k.split('|');
    const body = `${texts.slice(0, 6).join(' · ')}${texts.length > 6 ? ` · and ${texts.length - 6} more` : ''}${tail}`;
    const g = `${role}|${body}`;
    if (!groups.has(g)) groups.set(g, { role, body, ids: [] });
    groups.get(g).ids.push(id);
  }
  await Promise.all([...groups.values()].map((g) => notify(io, g.ids, { type: 'timetable', title, body: g.body, link: `/${g.role}/timetable` })));
  return by.size;
}

/* ───────── Reading ───────── */

/** Dates on which these weekly classes are not held: Map ownerOfferingId -> Map('YYYY-MM-DD' -> record). */
async function offDates(ownerIds) {
  const ids = [...new Set(ownerIds.map(String))];
  const out = new Map(ids.map((id) => [id, new Map()]));
  if (!ids.length) return out;
  const rows = await MissedClass.find({ offeringId: t({ $in: ids }), status: notRestored() }).lean();
  for (const r of rows) out.get(String(r.offeringId)).set(isoDay(r.date), r);
  return out;
}

/** Offerings whose weekly class on this date was cancelled (their room and teacher are free). */
const offOn = async (date) => new Set((await MissedClass.find({ date, status: notRestored() }).distinct('offeringId')).map(String));

/* ───────── Holidays announced on the University Calendar ───────── */

/** Puts the calendar's holiday events into the term's holidays (dates the office typed itself are kept). Returns true when changed. */
async function mirrorHolidays(semester) {
  const [start, end] = [dayDate(semester.startDate), dayDate(semester.endDate)];
  const events = await CalendarEvent.find({ type: 'Holiday', audience: 'All', 'scope.level': t({ $in: [null, 'university'] }), startDate: t({ $lte: end }), endDate: t({ $gte: start }) })
    .select('title startDate endDate').sort({ startDate: 1 }).lean();
  const own = (semester.holidays || []).filter((h) => !h.eventId);
  const taken = new Set(own.map((h) => isoDay(h.date)));
  const mirrored = [];
  for (const e of events) {
    const from = Math.max(start, dayDate(e.startDate));
    const to = Math.min(end, dayDate(e.endDate), from + (MAX_HOLIDAY_DAYS - 1) * DAY_MS);
    for (let d = from; d <= to; d += DAY_MS) {
      const key = isoDay(d);
      if (!taken.has(key)) { taken.add(key); mirrored.push({ date: new Date(d), name: e.title.slice(0, 120), eventId: e._id }); }
    }
  }
  const sign = (list) => list.map((h) => `${isoDay(h.date)}|${h.name}|${h.eventId}`).sort().join('\n');
  if (sign(mirrored) === sign((semester.holidays || []).filter((h) => h.eventId))) return false;
  semester.holidays = [...own, ...mirrored];
  await Semester.updateOne({ _id: semester._id }, { $set: { holidays: semester.holidays } });
  return true;
}

/* ───────── Keeping the records in step with the calendar ───────── */

/**
 * Brings one term up to date. quiet = nobody is told (the first publication of a timetable, the hourly check).
 * Returns { cancelled, restored, makeupsCancelled, notified }.
 */
async function syncTerm(semesterId, { io = null, quiet = false } = {}) {
  const none = { cancelled: 0, restored: 0, makeupsCancelled: 0, notified: 0 };
  const semester = await Semester.findById(semesterId).lean();
  if (!semester || !LIVE_TERM.includes(semester.status)) return none;
  const changed = await mirrorHolidays(semester);
  const [slots, registers, existing, booked] = await Promise.all([
    ClassSchedule.find({ semesterId, ...ClassSchedule.visible() }).populate({ path: 'offeringId', select: 'status catalogCourseId', populate: { path: 'catalogCourseId', select: 'code title' } }).lean(),
    ClassAttendance.find({ semesterId, status: 'Submitted' }).select('offeringId date').lean(),
    MissedClass.find({ semesterId }).lean(),
    MakeupSession.find({ semesterId, status: 'Scheduled', date: t({ $gte: dayDate(new Date()) }) }).populate({ path: 'offeringId', select: 'catalogCourseId', populate: { path: 'catalogCourseId', select: 'code title' } }).lean(),
  ]);
  const plan = termPlan(semester);
  const today = dayDate(new Date());
  const held = new Set(registers.map((r) => `${r.offeringId}|${weekOf(semester, r.date, plan)?.week || isoDay(r.date)}`));
  const recordOf = new Map(existing.map((r) => [`${r.offeringId}|${r.classNumber}`, r]));
  const live = slots.filter((s) => s.offeringId && LIVE_OFFERING.includes(s.offeringId.status));
  const names = new Map([...live.map((s) => [String(s.offeringId._id), labelOf(s.offeringId)]), ...booked.map((b) => [String(b.offeringId?._id), labelOf(b.offeringId)])]);

  const inserts = [];
  const back = []; // { record, text } classes held after all
  const again = []; // restored earlier, now on a holiday again
  const ops = [];
  for (const s of live) {
    const owner = String(s.offeringId._id);
    for (const c of classDates(semester, s.day)) {
      const rec = recordOf.get(`${owner}|${c.number}`);
      const reason = c.lost ? closedDay(semester, c.date)?.name || c.lost : '';
      const at = { date: c.date, startMin: s.startMin, endMin: s.endMin, period: c.period };
      if (!rec || rec.status === 'Restored') {
        if (!c.lost || held.has(`${owner}|${c.number}`)) continue;
        const doc = { offeringId: s.offeringId._id, semesterId: semester._id, classNumber: c.number, ...at, kind: 'Holiday', reason, status: 'Makeup Required' };
        (rec ? again : inserts).push(rec ? { ...doc, _id: rec._id } : doc);
      } else if (rec.kind === 'Holiday' && !c.lost && rec.status !== 'Makeup Completed') {
        back.push({ ...rec, date: c.date });
      } else if ((c.date >= today || rec.kind === 'Holiday') && (isoDay(rec.date) !== isoDay(c.date) || rec.startMin !== s.startMin || rec.endMin !== s.endMin || (rec.kind === 'Holiday' && c.lost && rec.reason !== reason))) {
        ops.push({ updateOne: { filter: { _id: rec._id }, update: { $set: { ...at, ...(rec.kind === 'Holiday' && c.lost ? { reason } : {}) } } } });
      }
    }
  }

  // Only what this run really wrote is announced, so two runs at the same moment never tell anybody twice.
  const fresh = [];
  if (inserts.length) {
    const r = await MissedClass.bulkWrite(inserts.map((d) => ({ updateOne: { filter: { offeringId: d.offeringId, classNumber: d.classNumber }, update: { $setOnInsert: d }, upsert: true } })), { ordered: false })
      .catch((err) => { if (err.code === 11000) return err.result; throw err; });
    for (const i of Object.keys(r?.upsertedIds || {})) fresh.push(inserts[i]);
  }
  for (const d of again) {
    const { _id, ...set } = d;
    if ((await MissedClass.updateOne({ _id, status: 'Restored' }, { $set: { ...set, makeupSessionId: null, cancelledBy: null } })).modifiedCount) fresh.push(d);
  }
  const restored = [];
  for (const r of back) if ((await MissedClass.updateOne({ _id: r._id, status: r.status }, { $set: { status: 'Restored', date: r.date, makeupSessionId: null } })).modifiedCount) restored.push(r);
  if (ops.length) await MissedClass.bulkWrite(ops, { ordered: false });

  // Makeup classes that are no longer needed, or whose day is closed now.
  const restoredSessions = new Set(restored.filter((r) => r.makeupSessionId).map((r) => String(r.makeupSessionId)));
  const dropped = [];
  for (const b of booked) {
    const closed = blockedDay(semester, b.date);
    const why = restoredSessions.has(String(b._id)) ? 'The regular class is held after all' : closed ? `${closed.type}: ${closed.name}` : null;
    if (!why) continue;
    if (!(await MakeupSession.updateOne({ _id: b._id, status: 'Scheduled' }, { $set: { status: 'Cancelled', cancelReason: why } })).modifiedCount) continue;
    dropped.push({ ...b, why });
    await makeupCancelled(b._id);
  }

  let notified = 0;
  if (!quiet) {
    const jobs = [];
    const line = (r) => ({ offeringId: r.offeringId, text: `${names.get(String(r.offeringId)) || 'Class'}, ${nice(r.date)}${r.reason ? ` (${r.reason})` : ''}` });
    const soon = fresh.filter((r) => r.date >= today);
    if (soon.length) jobs.push(tell(io, soon.map(line), { title: soon.length > 1 && new Set(soon.map((r) => r.reason)).size === 1 ? `Classes cancelled: ${soon[0].reason}` : 'Class cancelled', tail: '. A makeup class will be scheduled.' }));
    const again_ = restored.filter((r) => r.date >= today);
    if (again_.length) jobs.push(tell(io, again_.map((r) => line({ ...r, reason: '' })), { title: 'Class is held as usual', tail: '. The holiday was taken back.' }));
    if (dropped.length) jobs.push(tell(io, dropped.map((b) => ({ offeringId: b.offeringId._id, text: `${names.get(String(b.offeringId._id))}, ${nice(b.date)} ${clock(b.startMin)}` })), { title: 'Makeup class cancelled', tail: `. ${dropped[0].why}` }));
    notified = (await Promise.all(jobs)).reduce((n, x) => n + x, 0);
  }
  if (changed || fresh.length || restored.length || dropped.length) calendarChanged(busOf(io), { action: 'classes' });
  return { cancelled: fresh.length, restored: restored.length, makeupsCancelled: dropped.length, notified };
}

/** Every running or coming term (optionally only those touching [from, to]). */
async function syncTerms({ io = null, quiet = false, from = null, to = null, semesterIds = null } = {}) {
  const q = { status: t({ $in: LIVE_TERM }) };
  if (semesterIds) q._id = t({ $in: semesterIds });
  if (from && to) Object.assign(q, { startDate: t({ $lte: to }), endDate: t({ $gte: from }) });
  const total = { cancelled: 0, restored: 0, makeupsCancelled: 0, notified: 0 };
  for (const id of await Semester.find(q).distinct('_id')) {
    const r = await syncTerm(id, { io, quiet });
    for (const k of Object.keys(total)) total[k] += r[k];
  }
  return total;
}

/** A weekly slot was removed: its coming holiday records say nothing any more (past ones are kept). */
const slotRemoved = (offeringId) => MissedClass.deleteMany({ offeringId, kind: 'Holiday', status: 'Makeup Required', date: t({ $gte: dayDate(new Date()) }) });

/* ───────── The office cancels or restores one class ───────── */

class MissedClassError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}

/**
 * Cancels the weekly class of `date`. `offering` = the slot's owner with semesterId and catalogCourseId populated.
 * Returns the new record. Throws MissedClassError.
 */
async function cancelClass({ offering, date, reason, by, io }) {
  const semester = offering.semesterId;
  if (!LIVE_TERM.includes(semester?.status)) throw new MissedClassError(409, 'This term is over', 'INVALID_STATE');
  const slot = await ClassSchedule.findOne({ offeringId: offering._id, ...ClassSchedule.visible() }).lean();
  if (!slot) throw new MissedClassError(409, 'This course has no published class on the timetable', 'NOT_SCHEDULED');
  const c = classDates(semester, slot.day).find((x) => isoDay(x.date) === isoDay(date));
  if (!c) throw new MissedClassError(400, 'This course has no class on that date', 'NOT_A_CLASS_DAY');
  if (c.lost) throw new MissedClassError(409, `There is no class that day already (${c.lost})`, 'CLOSED_DAY');
  const week = weekOf(semester, c.date);
  const registers = await ClassAttendance.find({ offeringId: t({ $in: await groupIds([offering._id]) }), status: 'Submitted' }).select('date').lean();
  if (registers.some((r) => weekOf(semester, r.date)?.week === week?.week)) throw new MissedClassError(409, 'This class was held: its attendance is already submitted', 'ALREADY_HELD');
  const set = { semesterId: semester._id, period: c.period, date: c.date, startMin: slot.startMin, endMin: slot.endMin, kind: 'Cancelled', reason, status: 'Makeup Required', makeupSessionId: null, cancelledBy: by };
  let record;
  try {
    record = await MissedClass.findOneAndUpdate({ offeringId: offering._id, classNumber: c.number, status: 'Restored' }, { $set: set }, { upsert: true, returnDocument: 'after' });
  } catch (err) {
    if (err.code === 11000) throw new MissedClassError(409, 'This class is already cancelled', 'ALREADY_CANCELLED');
    throw err;
  }
  await tell(io, [{ offeringId: offering._id, text: `${labelOf(offering)}, ${nice(c.date)} ${clock(slot.startMin)} (${reason})` }], { title: 'Class cancelled', tail: '. A makeup class will be scheduled.' });
  calendarChanged(busOf(io), { action: 'classes' });
  return record;
}

/** The class is held after all. The caller has checked that its room and people are still free. */
async function restoreClass({ record, offering, io }) {
  const done = await MissedClass.findOneAndUpdate({ _id: record._id, kind: 'Cancelled', status: 'Makeup Required' }, { $set: { status: 'Restored' } }, { returnDocument: 'after' });
  if (!done) throw new MissedClassError(409, record.kind === 'Holiday' ? 'This day is a holiday: remove the holiday instead' : 'A makeup class was already scheduled for it: cancel that one first', 'INVALID_STATE');
  await tell(io, [{ offeringId: offering._id, text: `${labelOf(offering)}, ${nice(record.date)} ${clock(record.startMin)}` }], { title: 'Class is held as usual' });
  calendarChanged(busOf(io), { action: 'classes' });
  return done;
}

/* ───────── Makeup sessions ───────── */

/** New makeup sessions of a course take the place of its oldest missed classes (one each). */
async function linkSessions(offeringId, sessions) {
  const open = await MissedClass.find({ offeringId: t({ $in: await groupIds([offeringId]) }), status: 'Makeup Required' }).sort({ date: 1 }).lean();
  let i = 0;
  for (const s of [...sessions].sort((a, b) => a.date - b.date)) {
    while (i < open.length) {
      const m = open[i];
      i += 1;
      if (await claim(m._id, s._id)) break;
    }
  }
}

/** Gives a missed class its makeup session; false when somebody else did it first. */
async function claim(missedId, sessionId) {
  const r = await MissedClass.updateOne({ _id: missedId, status: 'Makeup Required' }, { $set: { status: 'Makeup Scheduled', makeupSessionId: sessionId } });
  if (r.modifiedCount) await MakeupSession.updateOne({ _id: sessionId }, { $set: { missedClassId: missedId } });
  return !!r.modifiedCount;
}
const makeupCompleted = (sessionId) => MissedClass.updateOne({ makeupSessionId: sessionId, status: 'Makeup Scheduled' }, { $set: { status: 'Makeup Completed' } });
const makeupCancelled = (sessionId) => MissedClass.updateOne({ makeupSessionId: sessionId, status: 'Makeup Scheduled' }, { $set: { status: 'Makeup Required', makeupSessionId: null } });

module.exports = {
  MissedClassError, classGroups, groupIds, peopleOf, tell, offDates, offOn, mirrorHolidays, syncTerm, syncTerms, slotRemoved,
  cancelClass, restoreClass, linkSessions, claim, makeupCompleted, makeupCancelled, labelOf, nice, notRestored,
};
