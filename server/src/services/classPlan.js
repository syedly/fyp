/**
 * The 14 classes of a course offering: which were held (register submitted), which are still to come, and which were
 * lost to a holiday or a cancellation, with the makeup class of each. The dates come from the term plan
 * (services/termPlan.js), the lost ones from MissedClass.
 *
 * Only a held regular class counts towards the 14. A lost class is never "completed": its makeup class is counted on its
 * own and fulfils it, so a course can never reach 15 of 14.
 */
const mongoose = require('mongoose');
const ClassSchedule = require('../models/ClassSchedule');
const ClassAttendance = require('../models/ClassAttendance');
const MakeupSession = require('../models/MakeupSession');
const MissedClass = require('../models/MissedClass');
const { planView, classDates, isoDay, dayDate, weekOf, termPlan } = require('./termPlan');
const { scheduleOwners } = require('./classAttendance');
const { classGroups, notRestored } = require('./missedClasses');
const { clock, DAY_NAMES } = require('../constants/timetable');

const t = mongoose.trusted;
const pct = (n, of) => (of ? Math.round((n / of) * 10000) / 100 : 0);

/** The counts of a course from its classes. */
function summaryOf(total, classes) {
  const n = (f) => classes.filter(f).length;
  const completed = n((c) => c.state === 'Completed');
  const cancelled = n((c) => ['Cancelled', 'Holiday'].includes(c.state));
  const makeup = { required: n((c) => c.makeup === 'Makeup Required'), scheduled: n((c) => c.makeup === 'Makeup Scheduled'), completed: n((c) => c.makeup === 'Makeup Completed') };
  return {
    total, completed, cancelled, pending: Math.max(0, total - completed - cancelled), notMarked: n((c) => c.notMarked), makeup,
    percent: pct(completed, total), fulfilled: Math.min(total, completed + makeup.completed),
  };
}

/** One class: a submitted register means it was held, whatever the calendar says. */
function classState(c, { held, record, today }) {
  const date = isoDay(c.date);
  if (held) return { state: 'Completed' };
  if (record) return { state: record.kind, reason: record.reason, makeup: record.status, missedId: record._id, makeupSessionId: record.makeupSessionId };
  if (c.lost) return { state: 'Holiday', reason: c.lost, makeup: 'Makeup Required' }; // a draft slot, or not synced yet
  return { state: 'Scheduled', ...(date === today ? { today: true } : date < today ? { notMarked: true } : {}) };
}

/**
 * Plans of several offerings at once: Map offeringId -> { term, plan, slot, classes, makeups, summary }.
 * The offerings need semesterId populated (whole record) and mergedClassId.
 */
async function plansFor(offerings, { drafts = false } = {}) {
  const out = new Map();
  if (!offerings.length) return out;
  const ids = offerings.map((o) => String(o._id));
  const [owners, groups] = await Promise.all([scheduleOwners(offerings), classGroups(ids)]);
  const every = [...new Set([...ids, ...owners.values(), ...[...groups.values()].flat()])];
  const [slots, registers, records, sessions] = await Promise.all([
    ClassSchedule.find({ offeringId: t({ $in: every }), ...(drafts ? {} : ClassSchedule.visible()) }).populate('roomId', 'roomNumber').lean(),
    ClassAttendance.find({ offeringId: t({ $in: ids }), status: 'Submitted' }).select('offeringId date').lean(),
    MissedClass.find({ offeringId: t({ $in: every }), status: notRestored() }).lean(),
    MakeupSession.find({ offeringId: t({ $in: every }), status: t({ $ne: 'Cancelled' }) }).populate('roomId', 'roomNumber').sort({ date: 1, startMin: 1 }).lean(),
  ]);
  const slotOf = new Map(slots.map((s) => [String(s.offeringId), s]));
  const today = isoDay(dayDate(new Date()));
  const terms = new Map(); // one plan per term
  const planOf = (s) => {
    const k = String(s?._id);
    if (!terms.has(k)) terms.set(k, { tp: termPlan(s), view: planView(s) });
    return terms.get(k);
  };
  for (const o of offerings) {
    const id = String(o._id);
    const semester = o.semesterId;
    const { tp, view } = planOf(semester);
    const owner = owners.get(id);
    const group = new Set([id, owner, ...(groups.get(id) || [])]);
    const slot = slotOf.get(owner);
    // A class is recognised by its week, so moving the slot to another weekday never turns a held class into a missing one.
    const held = new Set(registers.filter((r) => String(r.offeringId) === id).map((r) => weekOf(semester, r.date, tp)?.week || isoDay(r.date)));
    // The slot owner's record wins; a member's own record remains from before its class was merged.
    const recordOf = new Map([...records.filter((r) => group.has(String(r.offeringId)) && String(r.offeringId) !== owner), ...records.filter((r) => String(r.offeringId) === owner)].map((r) => [r.classNumber, r]));
    const mine = sessions.filter((m) => group.has(String(m.offeringId)));
    const byId = new Map(mine.map((m) => [String(m._id), m]));
    const sessionView = (m) => ({ _id: m._id, date: isoDay(m.date), time: `${clock(m.startMin)}–${clock(m.endMin)}`, room: m.roomId?.roomNumber || '', status: m.status });
    const classes = !slot ? [] : classDates(semester, slot.day).map((c) => {
      const s = classState(c, { held: held.has(c.number) || held.has(isoDay(c.date)), record: recordOf.get(c.number), today });
      const session = s.makeupSessionId && byId.get(String(s.makeupSessionId));
      return { number: c.number, period: c.period, date: isoDay(c.date), reason: null, makeup: null, ...s, makeupClass: session ? sessionView(session) : null };
    });
    out.set(id, {
      term: semester?.name || '', plan: view,
      slot: slot ? { day: slot.day, dayName: DAY_NAMES[slot.day], time: `${clock(slot.startMin)}–${clock(slot.endMin)}`, room: slot.roomId?.roomNumber || '', published: slot.published !== false } : null,
      classes,
      makeups: mine.map((m) => ({ ...sessionView(m), forClass: classes.find((c) => String(c.makeupSessionId || '') === String(m._id))?.number || null })),
      summary: summaryOf(view?.totalClasses || 0, classes),
    });
  }
  return out;
}

const classPlan = async (offering, opts) => (await plansFor([offering], opts)).get(String(offering._id));

module.exports = { classPlan, plansFor, summaryOf, classState };
