/**
 * Timetable availability engine (spec v2, Phase 9).
 *
 * Every class (a weekly regular class or a dated makeup session) is turned into a "booking"
 * { kind, id, offeringId, teacherId, sectionIds, roomId, day, date, startMin, endMin, label }.
 * A new class is free only when, for every overlapping booking, it shares neither the teacher, nor a class section,
 * nor an enrolled student, nor the classroom; and the room seats the class.
 * A class takes a whole slot or a time the office chose (constants/timetable.js), and a weekly class also may not land on
 * a makeup class that is already booked on one of its future dates. On a holiday or a set exam
 * date weekly classes are not held and block nobody (services/termPlan.js).
 * A merged (cross-listed) class has one timetable entry on its host offering; its bookings carry every section and
 * teacher of the class, and its context counts every member offering's students.
 */
const mongoose = require('mongoose');
const ClassSchedule = require('../models/ClassSchedule');
const MakeupSession = require('../models/MakeupSession');
const CourseOffering = require('../models/CourseOffering');
const CourseEnrollment = require('../models/CourseEnrollment');
const Classroom = require('../models/Classroom');
const Semester = require('../models/Semester');
const User = require('../models/User');
const MergedClass = require('../models/MergedClass');
const ClassSection = require('../models/ClassSection');
const { SHIFTS, CUSTOM, DAY_NAMES, clock, overlaps, slotOf } = require('../constants/timetable');
const { DAY_MS, dayDate, isoDay, closedDay, blockedDay, examDay, weekOf, noClass } = require('./termPlan');
const { offOn } = require('./missedClasses');

const t = mongoose.trusted;
const LIVE_OFFERING = ['Planned', 'Active'];

const todayUTC = () => dayDate(new Date());
/** Active merged class populated on an offering (OFFERING_POP), else null. */
const mergeOn = (o) => (o?.mergedClassId && o.mergedClassId.status === 'Active' ? o.mergedClassId : null);
const sectionIdsOf = (o) => [...new Set([o?.sectionId, ...(o?.sectionIds || []), ...(mergeOn(o)?.sectionIds || [])].filter(Boolean).map((s) => String(s._id || s)))];
const teacherIdsOf = (o) => [...new Set([o?.teacherId, ...(mergeOn(o)?.teacherIds || [])].filter(Boolean).map((s) => String(s._id || s)))];
const timeText = (b) => `${b.date ? isoDay(b.date) : DAY_NAMES[b.day]} ${clock(b.startMin)}–${clock(b.endMin)}`;

/** Offering + its sections, teacher, shift and class size (the larger of its enrollments and its sections' students). */
async function offeringContext(offeringId) {
  const offering = await CourseOffering.findById(offeringId)
    .populate('catalogCourseId', 'code title departmentId syllabus')
    .populate('sectionId', 'name shift semesterNumber programId')
    .populate('sectionIds', 'name shift semesterNumber programId')
    .populate('semesterId')
    .populate('teacherId', 'name email departmentId')
    .populate('programId', 'name code departmentId')
    .lean();
  if (!offering) return null;
  let sections = [offering.sectionId, ...(offering.sectionIds || [])].filter((s) => s && s._id);
  // A merged class is timetabled once (on its host offering) for every member offering.
  const merged = offering.mergedClassId ? await MergedClass.findOne({ _id: offering.mergedClassId, status: 'Active' }).lean() : null;
  const memberIds = merged ? merged.courseOfferingIds.map(String) : [String(offering._id)];
  if (merged) sections = [...sections, ...(await ClassSection.find({ _id: t({ $in: merged.sectionIds }) }).select('name shift semesterNumber programId').lean())];
  sections = sections.filter((s, i, all) => all.findIndex((x) => String(x._id) === String(s._id)) === i);
  const sectionIds = sections.map((s) => String(s._id));
  const [enrolled, inSections] = await Promise.all([
    CourseEnrollment.distinct('studentId', { offeringId: t({ $in: memberIds }), status: 'Enrolled' }).then((ids) => ids.length),
    sectionIds.length ? User.countDocuments({ role: 'Student', status: 'Active', sectionId: t({ $in: sectionIds }) }) : 0,
  ]);
  return {
    offering,
    sections,
    sectionIds,
    merged,
    memberIds,
    hostOfferingId: merged ? String(merged.hostOfferingId) : String(offering._id),
    teacherIds: [...new Set([offering.teacherId?._id, ...(merged?.teacherIds || [])].filter(Boolean).map(String))],
    teacherId: offering.teacherId ? String(offering.teacherId._id) : null,
    semester: offering.semesterId,
    shift: sections[0]?.shift || 'Regular',
    size: Math.max(enrolled, inSections),
    label: `${offering.catalogCourseId?.code || ''} ${offering.catalogCourseId?.title || ''}`.trim(),
    studentCache: new Map(),
  };
}

function bookingFromRegular(s) {
  const o = s.offeringId;
  return {
    kind: 'regular', id: String(s._id), offeringId: String(o._id), teacherId: o.teacherId ? String(o.teacherId._id || o.teacherId) : null, teacherIds: teacherIdsOf(o),
    memberIds: (mergeOn(o)?.courseOfferingIds || []).map(String), sectionIds: sectionIdsOf(o), roomId: String(s.roomId?._id || s.roomId), room: s.roomId?.roomNumber || '', day: s.day, date: null,
    startMin: s.startMin, endMin: s.endMin, semesterId: String(s.semesterId), slotKey: s.slotKey, shift: s.shift,
    label: `${o.catalogCourseId?.code || ''} ${o.catalogCourseId?.title || ''}`.trim(),
  };
}
function bookingFromMakeup(m) {
  const o = m.offeringId;
  return {
    kind: 'makeup', id: String(m._id), offeringId: String(o._id), teacherId: o.teacherId ? String(o.teacherId._id || o.teacherId) : null, teacherIds: teacherIdsOf(o),
    memberIds: (mergeOn(o)?.courseOfferingIds || []).map(String), sectionIds: sectionIdsOf(o), roomId: String(m.roomId?._id || m.roomId), room: m.roomId?.roomNumber || '', day: new Date(m.date).getUTCDay(), date: m.date,
    startMin: m.startMin, endMin: m.endMin, requestId: m.requestId ? String(m.requestId) : null, status: m.status,
    label: `${o.catalogCourseId?.code || ''} ${o.catalogCourseId?.title || ''}`.trim(),
  };
}
const OFFERING_POP = {
  path: 'offeringId', select: 'teacherId sectionId sectionIds catalogCourseId status mergedClassId',
  populate: [{ path: 'catalogCourseId', select: 'code title' }, { path: 'mergedClassId', select: 'status sectionIds teacherIds courseOfferingIds mergedClassCode label' }],
};

/** Regular classes of the given semesters (live offerings only). */
async function regularBookings(semesterIds) {
  if (!semesterIds.length) return [];
  const rows = await ClassSchedule.find({ semesterId: t({ $in: semesterIds }) }).populate(OFFERING_POP).populate('roomId', 'roomNumber').lean();
  return rows.filter((r) => r.offeringId && LIVE_OFFERING.includes(r.offeringId.status)).map(bookingFromRegular);
}

/** Semesters whose dates overlap [start, end]. */
const semestersBetween = (start, end) => Semester.find({ startDate: t({ $lte: end }), endDate: t({ $gte: start }) }).lean();

/** Weekly bookings that matter for a semester's regular timetable (every semester running at the same time). */
async function weeklyBookings(semester) {
  const sems = await semestersBetween(semester.startDate, semester.endDate);
  return regularBookings(sems.map((s) => s._id));
}

/** What a new or moved weekly class must not touch: weeklyBookings + the makeup classes still to come in the term. */
async function slotBookings(semester) {
  const from = new Date(Math.max(todayUTC(), dayDate(semester.startDate)));
  const [weekly, makeups] = await Promise.all([
    weeklyBookings(semester),
    MakeupSession.find({ date: t({ $gte: from, $lte: dayDate(semester.endDate) }), status: 'Scheduled' }).populate(OFFERING_POP).populate('roomId', 'roomNumber').lean(),
  ]);
  return [...weekly, ...makeups.filter((m) => m.offeringId && !blockedDay(semester, m.date)).map(bookingFromMakeup)];
}

/**
 * Problems of weekly classes that are already saved (checked again before they are published): a slot saved with other
 * times than its own, or another class of the term with the same room, teacher or section at the same time. `ids` = the classes to check.
 */
function savedProblems(bookings, ids) {
  const out = [];
  const share = (x, y) => x.some((v) => y.includes(v));
  bookings.forEach((a, i) => {
    if (ids.has(a.id) && a.slotKey !== CUSTOM) {
      const slot = slotOf(a.shift, a.slotKey);
      if (!slot || slot.start !== a.startMin || slot.end !== a.endMin) out.push({ type: 'slot', message: `${a.label} (${timeText(a)}) does not match its slot; move it to one` });
    }
    bookings.slice(i + 1).forEach((b) => {
      if (a.day !== b.day || !overlaps(a.startMin, a.endMin, b.startMin, b.endMin) || !(ids.has(a.id) || ids.has(b.id))) return;
      const both = `${a.label} and ${b.label}, ${timeText(a)}`;
      if (a.roomId === b.roomId) out.push({ type: 'room', message: `Room ${a.room} is given to two classes: ${both}` });
      if (share(a.teacherIds, b.teacherIds)) out.push({ type: 'teacher', message: `The same teacher has two classes: ${both}` });
      if (share(a.sectionIds, b.sectionIds)) out.push({ type: 'section', message: `The same section has two classes: ${both}` });
    });
  });
  return out;
}

/** Everything taught on one date: weekly classes of the running semesters (not on their holidays and exam dates, nor when cancelled) + makeup sessions. */
async function bookingsOn(date) {
  const sems = await semestersBetween(date, date);
  const open = sems.filter((s) => !blockedDay(s, date));
  const day = date.getUTCDay();
  const [weekly, off] = await Promise.all([regularBookings(open.map((s) => s._id)), offOn(date)]);
  const regular = weekly.filter((b) => b.day === day && !off.has(b.offeringId));
  const makeups = await MakeupSession.find({ date, status: t({ $ne: 'Cancelled' }) }).populate(OFFERING_POP).populate('roomId', 'roomNumber').lean();
  return [...regular, ...makeups.filter((m) => m.offeringId).map(bookingFromMakeup)];
}

/** Enrolled students per offering, cached on the context. */
async function studentsOf(ctx, offeringIds) {
  const missing = offeringIds.filter((id) => !ctx.studentCache.has(id));
  if (missing.length) {
    const rows = await CourseEnrollment.find({ offeringId: t({ $in: missing }), status: 'Enrolled' }).select('offeringId studentId').lean();
    for (const id of missing) ctx.studentCache.set(id, new Set());
    for (const r of rows) ctx.studentCache.get(String(r.offeringId)).add(String(r.studentId));
  }
  return (id) => ctx.studentCache.get(id) || new Set();
}

/**
 * Conflicts of a class of `ctx` at [startMin, endMin) against `bookings` (already limited to the same day/date).
 * `ignore(b)` skips bookings that are being replaced (the class being moved).
 */
async function conflictsFor(ctx, bookings, { startMin, endMin, roomId = null, ignore = () => false }) {
  const own = String(ctx.offering._id);
  const members = ctx.memberIds || [own];
  const hits = bookings.filter((b) => !ignore(b) && overlaps(startMin, endMin, b.startMin, b.endMin));
  const studentsFor = await studentsOf(ctx, [...new Set([...members, ...hits.map((b) => b.offeringId)])]);
  const mine = new Set(members.flatMap((m) => [...studentsFor(m)]));
  const teachers = ctx.teacherIds || (ctx.teacherId ? [ctx.teacherId] : []);
  const out = [];
  for (const b of hits) {
    const what = `${b.label} (${b.kind === 'makeup' ? 'makeup' : 'regular'}, ${timeText(b)}${b.room ? `, room ${b.room}` : ''})`;
    if ((b.teacherIds || [b.teacherId]).some((x) => x && teachers.includes(x))) out.push({ type: 'teacher', message: `Teacher already teaches ${what}` });
    if (b.sectionIds.some((s) => ctx.sectionIds.includes(s))) out.push({ type: 'section', message: `Section already has ${what}` });
    else if (!members.includes(b.offeringId)) {
      const theirs = studentsFor(b.offeringId);
      const shared = [...mine].filter((s) => theirs.has(s)).length;
      if (shared) out.push({ type: 'students', message: `${shared} enrolled student(s) also attend ${what}` });
    }
    if (roomId && b.roomId === String(roomId)) out.push({ type: 'room', message: `Room ${b.room} is booked for ${what}` });
  }
  return out;
}

/** Active rooms that seat the class and are not booked at that time, smallest suitable room first. */
function freeRooms(rooms, bookings, size, startMin, endMin, ignore = () => false) {
  const busy = new Set(bookings.filter((b) => !ignore(b) && overlaps(startMin, endMin, b.startMin, b.endMin)).map((b) => b.roomId));
  return rooms.filter((r) => r.capacity >= size && !busy.has(String(r._id)))
    .sort((a, b) => a.capacity - b.capacity || a.floor - b.floor || a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }))
    .map((r) => ({ _id: r._id, roomNumber: r.roomNumber, capacity: r.capacity, floor: r.floor }));
}
const activeRooms = () => Classroom.find({ status: 'Active' }).select('roomNumber capacity floor building').lean();

/** Weekly regular-slot grid for an offering: per day and slot, who is busy and which rooms are free. */
async function weeklyGrid(ctx) {
  const [bookings, rooms] = await Promise.all([slotBookings(ctx.semester), activeRooms()]);
  const ignore = (b) => b.kind === 'regular' && b.offeringId === String(ctx.offering._id);
  const shift = SHIFTS[ctx.shift];
  const days = [];
  for (const day of shift.days) {
    const sameDay = bookings.filter((b) => b.day === day);
    const slots = [];
    for (const s of shift.slots) {
      const conflicts = await conflictsFor(ctx, sameDay, { startMin: s.start, endMin: s.end, ignore });
      const rs = freeRooms(rooms, sameDay, ctx.size, s.start, s.end, ignore);
      slots.push({ key: s.key, label: s.label, start: s.start, end: s.end, time: `${clock(s.start)}–${clock(s.end)}`, conflicts, rooms: rs, available: !conflicts.length && rs.length > 0 });
    }
    days.push({ day, name: DAY_NAMES[day], slots });
  }
  const current = bookings.find(ignore) || null;
  return { shift: ctx.shift, size: ctx.size, days, current };
}

/** Problems with a makeup date that are not clashes: outside the semester, in the past, a holiday or an exam day. */
function dateProblems(semester, date) {
  const out = [];
  if (date < todayUTC()) out.push({ type: 'date', message: 'Date is in the past' });
  if (semester && (date < dayDate(semester.startDate) || date > dayDate(semester.endDate))) out.push({ type: 'date', message: 'Date is outside the semester' });
  // No class of any kind in an exam period, also while its week is only planned (the calendar shows it as exams).
  const closed = closedDay(semester, date) || examDay(semester, date);
  if (closed) out.push({ type: 'holiday', message: `${closed.type}: ${closed.name}` });
  return out;
}

/** Checks one dated makeup session; `ignoreId` = the session being moved. */
async function checkMakeup(ctx, { date, startMin, endMin, roomId, ignoreId = null }, rooms = null) {
  const bookings = await bookingsOn(date);
  const ignore = (b) => b.kind === 'makeup' && ignoreId && b.id === String(ignoreId);
  const problems = [...dateProblems(ctx.semester, date), ...(await conflictsFor(ctx, bookings, { startMin, endMin, roomId, ignore }))];
  const list = rooms || (await activeRooms());
  const suggestions = freeRooms(list, bookings, ctx.size, startMin, endMin, ignore);
  if (roomId) {
    const room = list.find((r) => String(r._id) === String(roomId));
    if (!room) problems.push({ type: 'room', message: 'Room is not active' });
    else if (room.capacity < ctx.size) problems.push({ type: 'capacity', message: `Room ${room.roomNumber} seats ${room.capacity}; the class has ${ctx.size} students` });
  }
  return { date: isoDay(date), startMin, endMin, roomId: roomId ? String(roomId) : null, problems, rooms: suggestions.slice(0, 8) };
}

/** A week (Monday start) of makeup availability for the offering's shift days. */
async function dateGrid(ctx, weekStart) {
  const monday = dayDate(weekStart);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const rooms = await activeRooms();
  const blocks = SHIFTS[ctx.shift].slots;
  const allowed = SHIFTS[ctx.shift].days;
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const date = new Date(monday.getTime() + i * DAY_MS);
    if (!allowed.includes(date.getUTCDay())) continue;
    const bookings = await bookingsOn(date);
    const base = dateProblems(ctx.semester, date);
    const slots = [];
    for (const b of blocks) {
      const conflicts = [...base, ...(await conflictsFor(ctx, bookings, { startMin: b.start, endMin: b.end }))];
      const rs = freeRooms(rooms, bookings, ctx.size, b.start, b.end);
      slots.push({ key: b.key, label: b.label, start: b.start, end: b.end, time: `${clock(b.start)}–${clock(b.end)}`, conflicts, rooms: rs.slice(0, 6), available: !conflicts.length && rs.length > 0 });
    }
    days.push({ date: isoDay(date), day: date.getUTCDay(), name: DAY_NAMES[date.getUTCDay()], week: weekOf(ctx.semester, date), slots });
  }
  return { shift: ctx.shift, size: ctx.size, weekStart: isoDay(monday), days };
}

/** Dates for a recurrence: once | weekly (every 7 days) | weekdays (chosen days each week) | custom (explicit dates). */
function recurrenceDates({ recurrence, startDate, count = 1, weekdays = [], dates = [] }) {
  const max = 60;
  if (recurrence === 'custom') return [...new Set(dates.map((d) => dayDate(d)).filter(Boolean).map(isoDay))].sort().slice(0, max).map(dayDate);
  const start = dayDate(startDate);
  if (!start) return [];
  if (recurrence === 'once') return [start];
  const n = Math.min(Math.max(Number(count) || 1, 1), max);
  if (recurrence === 'weekly') return Array.from({ length: n }, (_, i) => new Date(start.getTime() + i * 7 * DAY_MS));
  const days = new Set((weekdays || []).map(Number));
  if (!days.size) return [];
  const out = [];
  for (let d = start; out.length < n && d - start < 400 * DAY_MS; d = new Date(d.getTime() + DAY_MS)) if (days.has(d.getUTCDay())) out.push(d);
  return out;
}

module.exports = {
  dayDate, isoDay, todayUTC, closedDay, noClass, weekOf, offeringContext, regularBookings, weeklyBookings, slotBookings, savedProblems, bookingsOn,
  conflictsFor, freeRooms, activeRooms, weeklyGrid, dateGrid, checkMakeup, dateProblems, recurrenceDates, sectionIdsOf, timeText,
  bookingFromRegular, bookingFromMakeup, OFFERING_POP, LIVE_OFFERING, DAY_MS, teacherIdsOf, mergeOn,
};
