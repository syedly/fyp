/**
 * The 14 classes of one course offering with their dates: which were held (register submitted), which are next and which
 * are lost to a holiday and still need a makeup class. The dates come from the term plan (services/termPlan.js).
 */
const mongoose = require('mongoose');
const ClassSchedule = require('../models/ClassSchedule');
const ClassAttendance = require('../models/ClassAttendance');
const MakeupSession = require('../models/MakeupSession');
const { planView, classDates, isoDay, dayDate } = require('./termPlan');
const { clock, DAY_NAMES } = require('../constants/timetable');

const t = mongoose.trusted;

/** `offering` needs semesterId populated; `ownerId` is the offering that holds the weekly slot (the host of a merged class). */
async function classPlan(offering, ownerId, { drafts = false } = {}) {
  const semester = offering.semesterId;
  const plan = planView(semester);
  const [slot, registers, makeups] = await Promise.all([
    ClassSchedule.findOne({ offeringId: ownerId, ...(drafts ? {} : ClassSchedule.visible()) }).populate('roomId', 'roomNumber').lean(),
    ClassAttendance.find({ offeringId: offering._id, status: 'Submitted' }).select('date').lean(),
    MakeupSession.find({ offeringId: t({ $in: [...new Set([String(offering._id), String(ownerId)])] }), status: t({ $ne: 'Cancelled' }) }).populate('roomId', 'roomNumber').sort({ date: 1, startMin: 1 }).lean(),
  ]);
  const today = isoDay(dayDate(new Date()));
  const done = new Set(registers.map((r) => isoDay(r.date)));
  const classes = !slot ? [] : classDates(semester, slot.day).map((c) => {
    const date = isoDay(c.date);
    const state = done.has(date) ? 'Held' : c.lost ? 'No class' : date === today ? 'Today' : date > today ? 'Upcoming' : 'Not marked';
    return { number: c.number, period: c.period, date, state, reason: state === 'No class' ? c.lost : null };
  });
  const lost = classes.filter((c) => c.state === 'No class').length;
  return {
    term: semester?.name || '', plan,
    slot: slot ? { day: slot.day, dayName: DAY_NAMES[slot.day], time: `${clock(slot.startMin)}–${clock(slot.endMin)}`, room: slot.roomId?.roomNumber || '', published: slot.published !== false } : null,
    classes,
    makeups: makeups.map((m) => ({ _id: m._id, date: isoDay(m.date), time: `${clock(m.startMin)}–${clock(m.endMin)}`, room: m.roomId?.roomNumber || '', status: m.status })),
    summary: {
      total: plan?.totalClasses || 0, held: classes.filter((c) => c.state === 'Held').length + makeups.filter((m) => m.status === 'Completed').length,
      lost, needMakeup: Math.max(0, lost - makeups.length),
    },
  };
}

module.exports = { classPlan };
