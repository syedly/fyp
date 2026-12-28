/**
 * Official timetable (spec v2, Phase 9): classrooms, weekly regular classes, availability and the personal
 * timetables of teachers and students. Makeup classes live in makeupController; both share services/timetable.
 */
const mongoose = require('mongoose');
const Classroom = require('../models/Classroom');
const ClassSchedule = require('../models/ClassSchedule');
const MakeupSession = require('../models/MakeupSession');
const CourseOffering = require('../models/CourseOffering');
const CourseEnrollment = require('../models/CourseEnrollment');
const Semester = require('../models/Semester');
const { notify } = require('../services/notify');
const tt = require('../services/timetable');
const ProgramCourse = require('../models/ProgramCourse');
const MergedClass = require('../models/MergedClass');
const mergedClasses = require('../services/mergedClasses');
const sheetSvc = require('../services/timetableSheet');
const autopilotSvc = require('../services/timetableAutopilot');
const { studentSheets } = require('../services/studentTimetable');
const ics = require('../services/ics');
const Exam = require('../models/Exam');
const { sendTimetablePdf } = require('../services/timetablePdf');
const { getSettings } = require('../services/settings');
const ClassSection = require('../models/ClassSection');
const DegreeProgram = require('../models/DegreeProgram');
const { hasPermission } = require('../constants/permissions');
const { SHIFTS, DAY_NAMES, DAY_START, DAY_END, clock, slotOf, overlaps, makeupBlocks } = require('../constants/timetable');

const t = mongoose.trusted;
const fail = (res, status, error, code, extra = {}) => res.status(status).json({ error, code, ...extra });
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Department Coordinators only reach offerings of their own department (by course or program). */
function inScope(req, offering) {
  const me = req.adminUser;
  if (me?.adminType !== 'DepartmentCoordinator') return true;
  const dep = String(me.departmentId || '');
  return !!dep && [offering?.catalogCourseId?.departmentId, offering?.programId?.departmentId].some((d) => d && String(d._id || d) === dep);
}

/** Semesters in use now: Active ones, else those covering today, else the next Upcoming one. */
async function currentSemesters() {
  const active = await Semester.find({ status: 'Active' }).lean();
  if (active.length) return active;
  const today = tt.todayUTC();
  const covering = await Semester.find({ startDate: t({ $lte: today }), endDate: t({ $gte: today }), status: t({ $ne: 'Archived' }) }).lean();
  if (covering.length) return covering;
  const next = await Semester.findOne({ status: 'Upcoming' }).sort({ startDate: 1 }).lean();
  return next ? [next] : [];
}

/** Combined-class label of a populated offering (null when it is not in an active merged class). */
function combinedOf(o) {
  const m = tt.mergeOn(o);
  return m ? { _id: m._id, code: m.mergedClassCode, label: m.label, offerings: (m.courseOfferingIds || []).length } : null;
}

function scheduleView(s) {
  const o = s.offeringId || {};
  const combined = combinedOf(o);
  return {
    combined,
    _id: s._id, offeringId: o._id, semesterId: s.semesterId, shift: s.shift, day: s.day, dayName: DAY_NAMES[s.day], slotKey: s.slotKey,
    startMin: s.startMin, endMin: s.endMin, time: `${clock(s.startMin)}–${clock(s.endMin)}`, kind: 'regular',
    duration: s.endMin - s.startMin, published: s.published !== false,
    room: s.roomId ? { _id: s.roomId._id, roomNumber: s.roomId.roomNumber, capacity: s.roomId.capacity, status: s.roomId.status } : null,
    course: { code: o.catalogCourseId?.code || '', title: o.catalogCourseId?.title || '' },
    teacher: o.teacherId ? { _id: o.teacherId._id, name: o.teacherId.name } : null,
    sections: combined ? combined.label.split(' + ') : [o.sectionId, ...(o.sectionIds || [])].filter((x) => x && x.name).map((x) => x.name).filter((n, i, a) => a.indexOf(n) === i),
  };
}
const SCHEDULE_POP = [
  { path: 'offeringId', select: 'catalogCourseId teacherId sectionId sectionIds programId status mergedClassId', populate: [
    { path: 'catalogCourseId', select: 'code title departmentId' }, { path: 'teacherId', select: 'name' },
    { path: 'sectionId', select: 'name' }, { path: 'sectionIds', select: 'name' }, { path: 'programId', select: 'departmentId' },
    { path: 'mergedClassId', select: 'status sectionIds teacherIds courseOfferingIds mergedClassCode label' },
  ] },
  { path: 'roomId', select: 'roomNumber capacity status' },
];

function makeupView(m, me = null) {
  const o = m.offeringId || {};
  const mine = me ? (m.attendance || []).find((a) => String(a.studentId) === String(me)) : null;
  return {
    _id: m._id, kind: 'makeup', requestId: m.requestId, offeringId: o._id, title: m.title, date: tt.isoDay(m.date), day: new Date(m.date).getUTCDay(),
    dayName: DAY_NAMES[new Date(m.date).getUTCDay()], startMin: m.startMin, endMin: m.endMin, time: `${clock(m.startMin)}–${clock(m.endMin)}`,
    room: m.roomId ? { _id: m.roomId._id, roomNumber: m.roomId.roomNumber } : null, status: m.status,
    course: { code: o.catalogCourseId?.code || '', title: o.catalogCourseId?.title || '' },
    teacher: o.teacherId ? { _id: o.teacherId._id, name: o.teacherId.name } : null,
    sections: [o.sectionId, ...(o.sectionIds || [])].filter((x) => x && x.name).map((x) => x.name).filter((n, i, a) => a.indexOf(n) === i),
    attendanceTaken: !!m.attendanceTakenAt, ...(me ? { myAttendance: mine?.status || null } : { attendanceCount: (m.attendance || []).length }),
  };
}

/** Tells the teacher and the enrolled students that a class changed. */
async function tellClass(req, offering, title, body) {
  const io = req.app.get('io');
  // A merged class tells the students and teachers of every member offering.
  const merged = offering.mergedClassId ? await MergedClass.findOne({ _id: offering.mergedClassId._id || offering.mergedClassId, status: 'Active' }).select('courseOfferingIds teacherIds').lean() : null;
  const members = merged ? merged.courseOfferingIds : [offering._id];
  const students = await CourseEnrollment.find({ offeringId: t({ $in: members }), status: 'Enrolled' }).distinct('studentId');
  const teachers = [...new Set([offering.teacherId?._id || offering.teacherId, ...(merged?.teacherIds || [])].filter(Boolean).map(String))];
  await Promise.all([
    teachers.length ? notify(io, teachers, { type: 'timetable', title, body, link: '/teacher/timetable' }) : null,
    notify(io, students, { type: 'timetable', title, body, link: '/student/timetable' }),
  ]);
}

/* ───────── Classrooms ───────── */

async function listClassrooms(req, res, next) {
  try {
    const q = {};
    if (req.query.status) q.status = req.query.status;
    if (req.query.floor) q.floor = Number(req.query.floor);
    if (req.query.minCapacity) q.capacity = t({ $gte: Number(req.query.minCapacity) });
    if (req.query.search) q.roomNumber = new RegExp(escapeRegex(req.query.search), 'i');
    const items = await Classroom.find(q).lean();
    items.sort((a, b) => a.floor - b.floor || a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }));
    const sems = await currentSemesters();
    const counts = await ClassSchedule.aggregate([{ $match: { semesterId: { $in: sems.map((s) => s._id) } } }, { $group: { _id: '$roomId', n: { $sum: 1 } } }]);
    const byRoom = Object.fromEntries(counts.map((c) => [String(c._id), c.n]));
    res.json({ items: items.map((r) => ({ ...r, weeklyClasses: byRoom[String(r._id)] || 0 })), total: items.length });
  } catch (err) { next(err); }
}

async function createClassroom(req, res, next) {
  try {
    const { roomNumber, building, floor, capacity, facilities, status } = req.body;
    if (!roomNumber || !capacity) return fail(res, 400, 'Room number and capacity are required', 'VALIDATION_ERROR');
    const item = await Classroom.create({ roomNumber, building: building || 'Main Block', floor: floor ?? 1, capacity, facilities: facilities || [], status: status || 'Active' });
    res.status(201).json({ item });
  } catch (err) {
    if (err.code === 11000) return fail(res, 409, 'A room with this number already exists', 'DUPLICATE');
    next(err);
  }
}

/** Classes that use a room now and later (to reassign before deactivating it or after it becomes unavailable). */
async function roomBookings(roomId) {
  const sems = await currentSemesters();
  const [regular, makeups] = await Promise.all([
    ClassSchedule.find({ roomId, semesterId: t({ $in: sems.map((s) => s._id) }) }).populate(SCHEDULE_POP).lean(),
    MakeupSession.find({ roomId, status: 'Scheduled', date: t({ $gte: tt.todayUTC() }) }).populate(SCHEDULE_POP[0]).populate('roomId', 'roomNumber').sort({ date: 1, startMin: 1 }).lean(),
  ]);
  return { regular: regular.map(scheduleView), makeup: makeups.map((m) => makeupView(m)) };
}

async function updateClassroom(req, res, next) {
  try {
    const item = await Classroom.findById(req.params.id);
    if (!item) return fail(res, 404, 'Classroom not found', 'NOT_FOUND');
    const { roomNumber, building, floor, capacity, facilities, status } = req.body;
    if (capacity != null && Number(capacity) < item.capacity) {
      // A smaller room must still seat every class booked in it.
      const sems = await currentSemesters();
      const booked = await ClassSchedule.find({ roomId: item._id, semesterId: t({ $in: sems.map((s) => s._id) }) }).select('offeringId').lean();
      for (const b of booked) {
        const ctx = await tt.offeringContext(b.offeringId);
        if (ctx && ctx.size > Number(capacity)) return fail(res, 409, `${ctx.label} has ${ctx.size} students and is booked in this room`, 'ROOM_TOO_SMALL');
      }
    }
    if (roomNumber != null) item.roomNumber = roomNumber;
    if (building != null) item.building = building;
    if (floor != null) item.floor = floor;
    if (capacity != null) item.capacity = capacity;
    if (facilities) item.facilities = facilities;
    if (status) item.status = status;
    await item.save();
    const affected = item.status === 'Inactive' ? await roomBookings(item._id) : null;
    res.json({ item, ...(affected ? { affected, message: affected.regular.length + affected.makeup.length ? 'Room deactivated: reassign the classes listed under "affected".' : 'Room deactivated.' } : {}) });
  } catch (err) {
    if (err.code === 11000) return fail(res, 409, 'A room with this number already exists', 'DUPLICATE');
    next(err);
  }
}

async function classroomSchedule(req, res, next) {
  try {
    const room = await Classroom.findById(req.params.id).lean();
    if (!room) return fail(res, 404, 'Classroom not found', 'NOT_FOUND');
    res.json({ room, ...(await roomBookings(room._id)) });
  } catch (err) { next(err); }
}

/* ───────── Regular classes ───────── */

async function listSchedule(req, res, next) {
  try {
    const sems = req.query.semesterId ? [{ _id: req.query.semesterId }] : await currentSemesters();
    const q = { semesterId: t({ $in: sems.map((s) => s._id) }) };
    if (req.query.roomId) q.roomId = req.query.roomId;
    let rows = await ClassSchedule.find(q).populate(SCHEDULE_POP).lean();
    rows = rows.filter((r) => r.offeringId && inScope(req, r.offeringId));
    if (req.query.sectionId) rows = rows.filter((r) => tt.sectionIdsOf(r.offeringId).includes(String(req.query.sectionId)));
    if (req.query.teacherId) rows = rows.filter((r) => String(r.offeringId.teacherId?._id || '') === String(req.query.teacherId));
    rows.sort((a, b) => a.day - b.day || a.startMin - b.startMin);
    res.json({ items: rows.map(scheduleView), semesters: sems.map((s) => s._id) });
  } catch (err) { next(err); }
}

/** Offerings of a semester/section with their scheduling state (for the admin timetable page). */
async function schedulableOfferings(req, res, next) {
  try {
    const sems = req.query.semesterId ? [{ _id: req.query.semesterId }] : await currentSemesters();
    const q = { semesterId: t({ $in: sems.map((s) => s._id) }), status: t({ $in: tt.LIVE_OFFERING }) };
    if (req.query.sectionId) q.$or = [{ sectionId: req.query.sectionId }, { sectionIds: req.query.sectionId }];
    const offerings = (await CourseOffering.find(q).populate('catalogCourseId', 'code title departmentId').populate('teacherId', 'name')
      .populate('sectionId', 'name shift').populate('sectionIds', 'name shift').populate('programId', 'code departmentId')
      .populate('mergedClassId', 'status sectionIds teacherIds courseOfferingIds mergedClassCode label hostOfferingId').lean()).filter((o) => inScope(req, o));
    const schedules = await ClassSchedule.find({ offeringId: t({ $in: offerings.map((o) => o._id) }) }).populate('roomId', 'roomNumber').lean();
    const byOffering = Object.fromEntries(schedules.map((s) => [String(s.offeringId), s]));
    res.json({
      items: offerings.map((o) => {
        const s = byOffering[String(o._id)];
        const sections = [o.sectionId, ...(o.sectionIds || [])].filter((x) => x && x.name);
        return {
          _id: o._id, course: { code: o.catalogCourseId?.code, title: o.catalogCourseId?.title }, teacher: o.teacherId ? { _id: o.teacherId._id, name: o.teacherId.name } : null,
          sections: [...new Set(sections.map((x) => x.name))], shift: sections[0]?.shift || 'Regular', program: o.programId?.code || '',
          combined: combinedOf(o) ? { ...combinedOf(o), host: String(o.mergedClassId.hostOfferingId) === String(o._id), hostOfferingId: o.mergedClassId.hostOfferingId } : null,
          schedule: s ? { _id: s._id, day: s.day, dayName: DAY_NAMES[s.day], slotKey: s.slotKey, time: `${clock(s.startMin)}–${clock(s.endMin)}`, room: s.roomId?.roomNumber || '', published: s.published !== false } : null,
        };
      }),
    });
  } catch (err) { next(err); }
}

async function grid(req, res, next) {
  try {
    const ctx = await tt.offeringContext(req.query.offeringId);
    if (!ctx) return fail(res, 404, 'Offering not found', 'NOT_FOUND');
    if (!inScope(req, ctx.offering)) return fail(res, 403, 'This offering is outside your department', 'FORBIDDEN');
    const payload = req.query.weekOf ? await tt.dateGrid(ctx, req.query.weekOf) : await tt.weeklyGrid(ctx);
    res.json({ offering: { _id: ctx.offering._id, label: ctx.label, teacher: ctx.offering.teacherId?.name || '', sections: ctx.sections.map((s) => s.name) }, ...payload });
  } catch (err) { next(err); }
}

/** "HH:MM" → minutes after midnight, or null. */
function parseClock(v) {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(v || '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/**
 * The time of a regular class: a standard slot (R1, R2, W1, W2) or a custom start time + duration (slotKey CUSTOM,
 * 30 minutes to 4 hours, inside the teaching day 8:00–21:00). Returns { slot } or { error }.
 */
function resolveTime(shiftName, { slotKey, startTime, duration }) {
  const shift = SHIFTS[shiftName];
  if (slotKey === 'CUSTOM' || (!slotKey && startTime)) {
    const start = parseClock(startTime);
    const mins = Number(duration);
    if (start == null) return { error: [400, 'Start time must be HH:MM (24-hour)', 'INVALID_TIME'] };
    if (!Number.isInteger(mins) || mins < 30 || mins > 240) return { error: [400, 'Duration must be 30 to 240 minutes', 'INVALID_DURATION'] };
    if (start < DAY_START || start + mins > DAY_END) return { error: [400, `Classes must fit between ${clock(DAY_START)} and ${clock(DAY_END)}`, 'INVALID_TIME'] };
    return { slot: { key: 'CUSTOM', label: 'Custom', start, end: start + mins } };
  }
  const slot = slotOf(shiftName, slotKey);
  if (!slot) return { error: [400, `Slot must be one of ${shift.slots.map((s) => s.key).join(', ')} for the ${shiftName} shift, or CUSTOM with a start time and duration`, 'INVALID_SLOT'] };
  return { slot };
}

/** Only courses of the section's program semester (its curriculum) may be timetabled, when that curriculum exists. */
async function curriculumProblem(ctx) {
  const section = ctx.sections[0];
  if (!section?.programId) return null;
  const rows = await ProgramCourse.find({ programId: section.programId, semesterNumber: section.semesterNumber || 1, status: 'Active' }).select('catalogCourseId').lean();
  if (!rows.length) return null;
  const courseId = String(ctx.offering.catalogCourseId?._id || ctx.offering.catalogCourseId);
  if (rows.some((r) => String(r.catalogCourseId) === courseId)) return null;
  return [400, `${ctx.label} is not in semester ${section.semesterNumber || 1} of this program's curriculum`, 'NOT_IN_CURRICULUM'];
}

/** Validates a weekly regular class for an offering; returns { error } or { slot, room }. */
async function checkRegular(ctx, { day, slotKey, roomId, startTime, duration }, ignoreScheduleId = null) {
  const shift = SHIFTS[ctx.shift];
  if (!shift.days.includes(Number(day))) return { error: [400, `${ctx.shift} classes run on ${shift.days.map((d) => DAY_NAMES[d]).join(', ')}`, 'INVALID_DAY'] };
  const time = resolveTime(ctx.shift, { slotKey, startTime, duration });
  if (time.error) return { error: time.error };
  const { slot } = time;
  const notInCurriculum = await curriculumProblem(ctx);
  if (notInCurriculum) return { error: notInCurriculum };
  if (!ctx.teacherId) return { error: [400, 'Allocate a teacher to this offering before timetabling it', 'NO_TEACHER'] };
  const room = await Classroom.findById(roomId).lean();
  if (!room || room.status !== 'Active') return { error: [400, 'Choose an active classroom', 'ROOM_INACTIVE'] };
  if (room.capacity < ctx.size) return { error: [400, `Room ${room.roomNumber} seats ${room.capacity}; this class has ${ctx.size} students`, 'ROOM_TOO_SMALL'] };
  const bookings = (await tt.weeklyBookings(ctx.semester)).filter((b) => b.day === Number(day));
  const conflicts = await tt.conflictsFor(ctx, bookings, {
    startMin: slot.start, endMin: slot.end, roomId, ignore: (b) => b.kind === 'regular' && (b.id === String(ignoreScheduleId) || b.offeringId === String(ctx.offering._id)),
  });
  if (conflicts.length) return { error: [409, 'This slot clashes with another class', 'TIMETABLE_CLASH', { conflicts }] };
  return { slot, room };
}

/** Availability of one custom time for an offering: clashes, and free rooms that seat the class. */
async function checkTime(req, res, next) {
  try {
    const ctx = await tt.offeringContext(req.query.offeringId);
    if (!ctx) return fail(res, 404, 'Offering not found', 'NOT_FOUND');
    if (!inScope(req, ctx.offering)) return fail(res, 403, 'This offering is outside your department', 'FORBIDDEN');
    const day = Number(req.query.day);
    if (!SHIFTS[ctx.shift].days.includes(day)) return fail(res, 400, `${ctx.shift} classes run on ${SHIFTS[ctx.shift].days.map((d) => DAY_NAMES[d]).join(', ')}`, 'INVALID_DAY');
    const time = resolveTime(ctx.shift, { slotKey: 'CUSTOM', startTime: req.query.startTime, duration: Number(req.query.duration) });
    if (time.error) return fail(res, ...time.error);
    const ignore = (b) => b.kind === 'regular' && b.offeringId === String(ctx.offering._id);
    const [bookings, rooms] = await Promise.all([tt.weeklyBookings(ctx.semester), tt.activeRooms()]);
    const sameDay = bookings.filter((b) => b.day === day);
    const conflicts = await tt.conflictsFor(ctx, sameDay, { startMin: time.slot.start, endMin: time.slot.end, ignore });
    const free = tt.freeRooms(rooms, sameDay, ctx.size, time.slot.start, time.slot.end, ignore);
    res.json({ day, dayName: DAY_NAMES[day], time: `${clock(time.slot.start)}–${clock(time.slot.end)}`, size: ctx.size, conflicts, rooms: free, available: !conflicts.length && free.length > 0 });
  } catch (err) { next(err); }
}

async function createSchedule(req, res, next) {
  try {
    const { offeringId, day, slotKey, roomId, startTime, duration } = req.body;
    const ctx = await tt.offeringContext(offeringId);
    if (!ctx) return fail(res, 400, 'Offering not found', 'VALIDATION_ERROR');
    if (!tt.LIVE_OFFERING.includes(ctx.offering.status)) return fail(res, 400, 'Only planned or active offerings can be timetabled', 'VALIDATION_ERROR');
    if (!inScope(req, ctx.offering)) return fail(res, 403, 'This offering is outside your department', 'FORBIDDEN');
    if (ctx.merged && ctx.hostOfferingId !== String(offeringId)) {
      return fail(res, 409, `This offering is taught in merged class ${ctx.merged.mergedClassCode} (${ctx.merged.label}); schedule the class once, on its host offering.`, 'MERGED_MEMBER', { hostOfferingId: ctx.hostOfferingId });
    }
    if (await ClassSchedule.exists({ offeringId })) return fail(res, 409, 'This subject already has its regular class this week (one regular class per subject per week). Move the existing class instead, or request a makeup class.', 'ALREADY_SCHEDULED');
    const check = await checkRegular(ctx, { day, slotKey, roomId, startTime, duration });
    if (check.error) return fail(res, ...check.error);
    // New classes start as drafts; "Publish" sends them to the teacher's and students' timetables in one go.
    const publishNow = req.body.publish === true;
    const item = await ClassSchedule.create({
      offeringId, semesterId: ctx.semester._id, shift: ctx.shift, day: Number(day), slotKey: check.slot.key, startMin: check.slot.start, endMin: check.slot.end, roomId,
      createdBy: req.user.sub, published: publishNow, publishedAt: publishNow ? new Date() : null,
    });
    await mergedClasses.syncSchedule(offeringId);
    if (publishNow) await tellClass(req, ctx.offering, `Timetable: ${ctx.label}`, `${DAY_NAMES[day]} ${clock(check.slot.start)}–${clock(check.slot.end)}, room ${check.room.roomNumber}`);
    const full = await ClassSchedule.findById(item._id).populate(SCHEDULE_POP).lean();
    res.status(201).json({ item: scheduleView(full) });
  } catch (err) {
    if (err.code === 11000) return fail(res, 409, 'This subject already has its regular class', 'ALREADY_SCHEDULED');
    next(err);
  }
}

async function updateSchedule(req, res, next) {
  try {
    const item = await ClassSchedule.findById(req.params.id);
    if (!item) return fail(res, 404, 'Timetable entry not found', 'NOT_FOUND');
    const ctx = await tt.offeringContext(item.offeringId);
    if (!ctx) return fail(res, 404, 'Offering not found', 'NOT_FOUND');
    if (!inScope(req, ctx.offering)) return fail(res, 403, 'This offering is outside your department', 'FORBIDDEN');
    const custom = req.body.slotKey === 'CUSTOM' || (!req.body.slotKey && req.body.startTime);
    const keepCustom = !req.body.slotKey && !req.body.startTime && item.slotKey === 'CUSTOM';
    const next_ = {
      day: req.body.day ?? item.day, roomId: req.body.roomId || item.roomId,
      slotKey: custom || keepCustom ? 'CUSTOM' : req.body.slotKey || item.slotKey,
      startTime: custom ? req.body.startTime : keepCustom ? `${Math.floor(item.startMin / 60)}:${String(item.startMin % 60).padStart(2, '0')}` : undefined,
      duration: custom ? req.body.duration : keepCustom ? item.endMin - item.startMin : undefined,
    };
    const check = await checkRegular(ctx, next_, item._id);
    if (check.error) return fail(res, ...check.error);
    Object.assign(item, { day: Number(next_.day), slotKey: check.slot.key, roomId: next_.roomId, startMin: check.slot.start, endMin: check.slot.end, shift: ctx.shift });
    await item.save();
    await mergedClasses.syncSchedule(item.offeringId);
    if (item.published !== false) await tellClass(req, ctx.offering, `Timetable changed: ${ctx.label}`, `Now ${DAY_NAMES[item.day]} ${clock(item.startMin)}–${clock(item.endMin)}, room ${check.room.roomNumber}`);
    const full = await ClassSchedule.findById(item._id).populate(SCHEDULE_POP).lean();
    res.json({ item: scheduleView(full) });
  } catch (err) { next(err); }
}

async function deleteSchedule(req, res, next) {
  try {
    const item = await ClassSchedule.findById(req.params.id);
    if (!item) return fail(res, 404, 'Timetable entry not found', 'NOT_FOUND');
    const ctx = await tt.offeringContext(item.offeringId);
    if (ctx && !inScope(req, ctx.offering)) return fail(res, 403, 'This offering is outside your department', 'FORBIDDEN');
    await item.deleteOne();
    await mergedClasses.syncSchedule(item.offeringId);
    if (ctx && item.published !== false) await tellClass(req, ctx.offering, `Timetable: ${ctx.label} removed`, `The ${DAY_NAMES[item.day]} class was removed from the timetable`);
    res.json({ ok: true });
  } catch (err) { next(err); }
}

/**
 * Publishes the draft classes of a semester (optionally one section): they appear on the teachers' and students'
 * timetables and each of them is notified once. Returns how many classes were published.
 */
/**
 * Auto-timetable: every live offering of a term (or of one section) that has a teacher but no weekly class yet gets
 * the first standard slot with no teacher / section / student clash, spread over the week (days on which its
 * sections have the fewest classes first), in the smallest free room that seats all its students. Classes are
 * created as drafts: the admin reviews them in the grid and publishes. Returns what was placed and what was skipped.
 */
/** Section ids of a program in a term (for the program-wide scope of auto-schedule and publish). */
const programSectionIds = (programId, semesterId) => ClassSection.find({ programId, ...(semesterId ? { semesterId } : {}) }).distinct('_id').then((ids) => ids.map(String));

/**
 * Places the unscheduled classes of a term (or of one section, or of one program's sections). A merged class whose
 * host offering is outside the scope is still placed, once, through that host.
 */
async function placeClasses(req, { semester, sectionId = null, programId = null }) {
  const q = { semesterId: semester._id, status: t({ $in: tt.LIVE_OFFERING }) };
  if (sectionId) q.$or = [{ sectionId }, { sectionIds: sectionId }];
  if (programId) {
    const ids = await programSectionIds(programId, semester._id);
    q.$or = [{ sectionId: t({ $in: ids }) }, { sectionIds: t({ $in: ids }) }];
  }
  let offerings = await CourseOffering.find(q).populate('catalogCourseId', 'code departmentId').populate('programId', 'departmentId')
    .populate('sectionId', 'name').populate('mergedClassId', 'status hostOfferingId').sort({ sectionId: 1, createdAt: 1 }).lean();
  const missingHosts = [...new Set(offerings.filter((o) => o.mergedClassId?.status === 'Active').map((o) => String(o.mergedClassId.hostOfferingId)))]
    .filter((id) => !offerings.some((o) => String(o._id) === id));
  if (missingHosts.length) {
    offerings = offerings.concat(await CourseOffering.find({ _id: t({ $in: missingHosts }) }).populate('catalogCourseId', 'code departmentId')
      .populate('programId', 'departmentId').populate('sectionId', 'name').lean());
  }
  offerings = offerings.filter((o) => inScope(req, o));
  return placeOfferings(req, semester, offerings);
}

async function placeOfferings(req, semester, offerings) {
  const done = new Set((await ClassSchedule.find({ offeringId: t({ $in: offerings.map((o) => o._id) }) }).select('offeringId').lean()).map((s) => String(s.offeringId)));
  const [rooms, existing] = await Promise.all([tt.activeRooms(), tt.weeklyBookings(semester)]);
  const bookings = [...existing];
  const scheduled = [];
  const skipped = [];

  for (const o of offerings) {
    if (done.has(String(o._id))) continue;
    const ctx = await tt.offeringContext(o._id);
    if (!ctx || (ctx.merged && ctx.hostOfferingId !== String(o._id))) continue; // a merged class is placed once, on its host
    const sections = ctx.sections.map((s) => s.name).join(' + ');
    const skip = (reason) => skipped.push({ offeringId: o._id, label: ctx.label, sections, reason });
    if (!ctx.teacherId) { skip('No teacher assigned yet'); continue; }
    const notInCurriculum = await curriculumProblem(ctx);
    if (notInCurriculum) { skip(notInCurriculum[1]); continue; }
    if (!rooms.some((r) => r.capacity >= ctx.size)) { skip(`No active room seats ${ctx.size} students`); continue; }

    const shift = SHIFTS[ctx.shift];
    const load = (day) => bookings.filter((b) => b.day === day && b.sectionIds.some((s) => ctx.sectionIds.includes(s))).length;
    const days = [...shift.days].sort((a, b) => load(a) - load(b) || shift.days.indexOf(a) - shift.days.indexOf(b));
    let placed = null;
    for (const day of days) {
      const sameDay = bookings.filter((b) => b.day === day);
      for (const slot of shift.slots) {
        const conflicts = await tt.conflictsFor(ctx, sameDay, { startMin: slot.start, endMin: slot.end });
        if (conflicts.length) continue;
        const room = tt.freeRooms(rooms, sameDay, ctx.size, slot.start, slot.end)[0];
        if (room) { placed = { day, slot, room }; break; }
      }
      if (placed) break;
    }
    if (!placed) { skip('No free slot this week without a clash (teacher, section or room)'); continue; }

    const item = await ClassSchedule.create({
      offeringId: o._id, semesterId: semester._id, shift: ctx.shift, day: placed.day, slotKey: placed.slot.key,
      startMin: placed.slot.start, endMin: placed.slot.end, roomId: placed.room._id, createdBy: req.user.sub, published: false, publishedAt: null,
    });
    await mergedClasses.syncSchedule(o._id);
    bookings.push({
      kind: 'regular', id: String(item._id), offeringId: String(o._id), teacherId: ctx.teacherId, teacherIds: ctx.teacherIds, memberIds: ctx.memberIds,
      sectionIds: ctx.sectionIds, roomId: String(placed.room._id), room: placed.room.roomNumber, day: placed.day, date: null,
      startMin: placed.slot.start, endMin: placed.slot.end, semesterId: String(semester._id), slotKey: placed.slot.key, label: ctx.label,
    });
    scheduled.push({
      offeringId: o._id, label: ctx.label, sections, teacher: ctx.offering.teacherId?.name || '', students: ctx.size,
      day: DAY_NAMES[placed.day], time: `${clock(placed.slot.start)}–${clock(placed.slot.end)}`, room: placed.room.roomNumber, capacity: placed.room.capacity,
    });
  }
  return { scheduled, skipped, alreadyScheduled: done.size };
}

async function autoSchedule(req, res, next) {
  try {
    const semester = await Semester.findById(req.body.semesterId).lean();
    if (!semester) return fail(res, 404, 'Term not found', 'NOT_FOUND');
    res.json(await placeClasses(req, { semester, sectionId: req.body.sectionId || null, programId: req.body.programId || null }));
  } catch (err) {
    if (err.code === 11000) return fail(res, 409, 'A class was scheduled by someone else at the same time. Run it again.', 'ALREADY_SCHEDULED');
    next(err);
  }
}

/* ───────── Program sheet (all semesters of one degree) ───────── */

/** Coordinators only reach programs of their own department. */
const programInScope = (req, program) => req.adminUser?.adminType !== 'DepartmentCoordinator'
  || (!!req.adminUser.departmentId && String(program.departmentId || '') === String(req.adminUser.departmentId));

async function programSheet(req, res, next) {
  try {
    const semesterId = req.query.semesterId || (await currentSemesters())[0]?._id;
    if (!semesterId) return fail(res, 404, 'No term is set up yet', 'NOT_FOUND');
    const [semester, sheet] = await Promise.all([
      Semester.findById(semesterId).select('name status startDate endDate').lean(),
      sheetSvc.programSheet({ semesterId, programId: req.query.programId }),
    ]);
    if (!semester) return fail(res, 404, 'Term not found', 'NOT_FOUND');
    if (!sheet) return fail(res, 404, 'Degree program not found', 'NOT_FOUND');
    if (!programInScope(req, sheet.program)) return fail(res, 403, 'This program is outside your department', 'FORBIDDEN');
    res.json({ term: semester, ...sheet });
  } catch (err) { next(err); }
}

/** The program sheet as an A4 landscape PDF: ?semesters=all (every opened semester) or a list such as 1,3,5; &layout=one fits it on one page. */
async function programSheetPdf(req, res, next) {
  try {
    const semesterId = req.query.semesterId || (await currentSemesters())[0]?._id;
    if (!semesterId) return fail(res, 404, 'No term is set up yet', 'NOT_FOUND');
    const [semester, sheet, settings] = await Promise.all([
      Semester.findById(semesterId).select('name').lean(),
      sheetSvc.programSheet({ semesterId, programId: req.query.programId }),
      getSettings(),
    ]);
    if (!semester) return fail(res, 404, 'Term not found', 'NOT_FOUND');
    if (!sheet) return fail(res, 404, 'Degree program not found', 'NOT_FOUND');
    if (!programInScope(req, sheet.program)) return fail(res, 403, 'This program is outside your department', 'FORBIDDEN');
    const raw = String(req.query.semesters || 'all');
    const numbers = raw === 'all' ? [] : [...new Set(raw.split(',').map(Number))].filter((n) => n >= 1 && n <= sheet.semesters.length);
    return sendTimetablePdf(res, { sheet, term: semester, numbers, onePage: req.query.layout === 'one', university: String(settings?.universityName || 'Feham University').toUpperCase() });
  } catch (err) { return next(err); }
}

/**
 * Auto-generate: first merges same-course classes taught by the same teacher (when the office may manage merged
 * classes), then places every unscheduled class of the program (or the whole term) as drafts. Nothing reaches
 * teachers or students until the office publishes.
 */
async function autoGenerate(req, res, next) {
  try {
    const { semesterId, programId = null } = req.body;
    const semester = await Semester.findById(semesterId).lean();
    if (!semester) return fail(res, 404, 'Term not found', 'NOT_FOUND');
    if (programId) {
      const program = await DegreeProgram.findById(programId).select('departmentId').lean();
      if (!program) return fail(res, 404, 'Degree program not found', 'NOT_FOUND');
      if (!programInScope(req, program)) return fail(res, 403, 'This program is outside your department', 'FORBIDDEN');
    }
    res.json(await generateFor(req, semester, programId));
  } catch (err) {
    if (err.code === 11000) return fail(res, 409, 'A class was scheduled by someone else at the same time. Run it again.', 'ALREADY_SCHEDULED');
    next(err);
  }
}

/** Merge (when allowed) then place: the body of Auto-generate, also the last step of the autopilot. */
async function generateFor(req, semester, programId) {
  const canMerge = hasPermission(req.authUser, 'admin.merged.manage');
  const merges = canMerge
    ? await sheetSvc.autoMerge({ semesterId: semester._id, programId, actor: req.authUser, inScope: (o) => inScope(req, o) })
    : { merged: [], suggestions: [], skipped: [], note: 'You cannot manage merged classes, so classes were not merged' };
  const placed = await placeClasses(req, { semester, programId });
  return { ...placed, merges };
}

/**
 * Autopilot for one degree and term, each step optional and only with its right:
 * 1. openSemesters: open the one section of program semesters that have none (sections create);
 * 2. assignTeachers: give every course without a teacher the best available eligible one (allocation manage);
 * 3. generate: Auto-generate (merge + place as drafts). Nothing is published.
 */
async function autopilot(req, res, next) {
  try {
    const { semesterId, programId, openSemesters = [], assignTeachers = false, generate = false } = req.body;
    const [semester, program] = await Promise.all([
      Semester.findById(semesterId).lean(),
      DegreeProgram.findById(programId).select('code name totalSemesters departmentId').lean(),
    ]);
    if (!semester) return fail(res, 404, 'Term not found', 'NOT_FOUND');
    if (!program) return fail(res, 404, 'Degree program not found', 'NOT_FOUND');
    if (!programInScope(req, program)) return fail(res, 403, 'This program is outside your department', 'FORBIDDEN');
    const can = (p) => hasPermission(req.authUser, p);
    const steps = {};
    if (openSemesters.length) {
      steps.open = can('admin.sections.create')
        ? await autopilotSvc.openSemesters({ program, semester, numbers: openSemesters, by: req.user.sub })
        : { denied: 'Opening sections needs the right to create sections', opened: [], skipped: [] };
    }
    if (assignTeachers) {
      steps.teachers = can('admin.allocation.manage')
        ? await autopilotSvc.assignMissingTeachers({ programId: program._id, semesterId: semester._id, actor: req.authUser })
        : { denied: 'Assigning teachers needs the allocation right', assigned: [], unassigned: [] };
      const byTeacher = new Map();
      for (const a of steps.teachers.assigned) {
        const k = String(a.teacher._id);
        if (!byTeacher.has(k)) byTeacher.set(k, []);
        byTeacher.get(k).push(`${a.code} ${a.title} (${a.section})`);
      }
      const io = req.app.get('io');
      await Promise.all([...byTeacher].map(([id, list]) => notify(io, [id], {
        type: 'allocation', title: `New course${list.length > 1 ? 's' : ''} assigned`, body: `${semester.name}: ${list.join('; ')}`, link: '/teacher/dashboard',
      }).catch(() => null)));
    }
    if (generate) steps.generate = await generateFor(req, semester, program._id);
    res.json({ program: { _id: program._id, code: program.code }, term: { _id: semester._id, name: semester.name }, steps });
  } catch (err) {
    if (err.code === 11000) return fail(res, 409, 'A class was scheduled by someone else at the same time. Run it again.', 'ALREADY_SCHEDULED');
    next(err);
  }
}

/** Accepts a merge suggestion: one teacher for every listed section, then one merged class. */
async function mergeSuggestion(req, res, next) {
  try {
    const { offeringIds, teacherId } = req.body;
    const offerings = await CourseOffering.find({ _id: t({ $in: offeringIds }) }).populate('catalogCourseId', 'departmentId').populate('programId', 'departmentId').lean();
    if (offerings.some((o) => !inScope(req, o))) return fail(res, 403, 'One of these sections is outside your department', 'FORBIDDEN');
    const r = await sheetSvc.mergeWithTeacher({ offeringIds, teacherId, actor: req.authUser });
    if (r.error) return fail(res, ...r.error);
    const moved = [...new Set(r.changed.map((c) => c.from).filter(Boolean))];
    const io = req.app.get('io');
    await Promise.all([
      notify(io, [teacherId], { type: 'allocation', title: `Combined class: ${r.mergedClass.title}`, body: `You now teach ${r.mergedClass.label} together as ${r.mergedClass.mergedClassCode}.`, link: '/teacher/dashboard' }),
      moved.length ? notify(io, moved, { type: 'allocation', title: `Course moved: ${r.mergedClass.title}`, body: `${r.mergedClass.label} is now taught as one combined class by another teacher.`, link: '/teacher/dashboard' }) : null,
    ]);
    res.status(201).json({ item: { _id: r.mergedClass._id, code: r.mergedClass.mergedClassCode, label: r.mergedClass.label, totalStudents: r.mergedClass.totalStudents }, changed: r.changed.length });
  } catch (err) {
    if (err instanceof mergedClasses.MergeError) return fail(res, err.status, err.message, err.code, err.extra || {});
    next(err);
  }
}

async function publishSchedule(req, res, next) {
  try {
    const sems = req.body.semesterId ? [{ _id: req.body.semesterId }] : await currentSemesters();
    let drafts = await ClassSchedule.find({ semesterId: t({ $in: sems.map((s) => s._id) }), published: false }).populate(SCHEDULE_POP).lean();
    drafts = drafts.filter((d) => d.offeringId && inScope(req, d.offeringId));
    if (req.body.sectionId) drafts = drafts.filter((d) => tt.sectionIdsOf(d.offeringId).includes(String(req.body.sectionId)));
    if (req.body.programId) {
      const ids = new Set(await programSectionIds(req.body.programId, req.body.semesterId || null));
      drafts = drafts.filter((d) => tt.sectionIdsOf(d.offeringId).some((x) => ids.has(x)));
    }
    if (!drafts.length) return res.json({ published: 0, message: 'Nothing to publish: every class here is already published' });
    await ClassSchedule.updateMany({ _id: t({ $in: drafts.map((d) => d._id) }), published: false }, { $set: { published: true, publishedAt: new Date() } });

    // One notification per person, listing their new classes.
    const io = req.app.get('io');
    const lines = new Map();
    const add = (id, line) => { if (!id) return; const k = String(id); if (!lines.has(k)) lines.set(k, []); lines.get(k).push(line); };
    // A merged class's entry reaches the students and teachers of every member offering.
    const membersOf = (d) => (tt.mergeOn(d.offeringId)?.courseOfferingIds || [d.offeringId._id]).map(String);
    const enrolled = await CourseEnrollment.find({ offeringId: t({ $in: drafts.flatMap(membersOf) }), status: 'Enrolled' }).select('offeringId studentId').lean();
    for (const d of drafts) {
      const v = scheduleView(d);
      const line = `${v.course.code} ${v.dayName} ${v.time}, room ${v.room?.roomNumber || '-'}`;
      for (const id of tt.teacherIdsOf(d.offeringId)) add(id, line);
      const members = new Set(membersOf(d));
      for (const e of enrolled) if (members.has(String(e.offeringId))) add(e.studentId, line);
    }
    const teacherIds = new Set(drafts.flatMap((d) => tt.teacherIdsOf(d.offeringId)));
    await Promise.all([...lines.entries()].map(([id, l]) => notify(io, [id], {
      type: 'timetable', title: 'Timetable published', body: l.slice(0, 8).join(' · ') + (l.length > 8 ? ` · and ${l.length - 8} more` : ''),
      link: teacherIds.has(id) ? '/teacher/timetable' : '/student/timetable',
    })));
    res.json({ published: drafts.length, notified: lines.size });
  } catch (err) { next(err); }
}

/* ───────── Calendar + personal timetables ───────── */

function calendarOf(s) {
  const today = tt.todayUTC();
  const start = tt.dayDate(s.startDate);
  const weeks = Array.from({ length: s.totalWeeks || 14 }, (_, i) => {
    const from = new Date(start.getTime() + i * 7 * tt.DAY_MS);
    return { week: i + 1, from: tt.isoDay(from), to: tt.isoDay(new Date(from.getTime() + 6 * tt.DAY_MS)), period: i + 1 <= (s.midtermEndWeek || 7) ? 'Midterm' : 'Final term' };
  });
  return {
    _id: s._id, name: s.name, startDate: tt.isoDay(s.startDate), endDate: tt.isoDay(s.endDate), status: s.status,
    totalWeeks: s.totalWeeks || 14, midtermEndWeek: s.midtermEndWeek || 7, current: tt.weekOf(s, today),
    midtermExam: s.midtermExamStart ? { start: tt.isoDay(s.midtermExamStart), end: tt.isoDay(s.midtermExamEnd || s.midtermExamStart) } : null,
    finalExam: s.finalExamStart ? { start: tt.isoDay(s.finalExamStart), end: tt.isoDay(s.finalExamEnd || s.finalExamStart) } : null,
    holidays: (s.holidays || []).map((h) => ({ date: tt.isoDay(h.date), name: h.name })).sort((a, b) => a.date.localeCompare(b.date)),
    prepDays: (s.prepDays || []).map((h) => ({ date: tt.isoDay(h.date), name: h.name })).sort((a, b) => a.date.localeCompare(b.date)),
    registration: s.registrationStart ? { start: tt.isoDay(s.registrationStart), end: s.registrationEnd ? tt.isoDay(s.registrationEnd) : null } : null,
    weeks,
  };
}

async function calendar(req, res, next) {
  try {
    const sems = req.query.semesterId ? await Semester.find({ _id: req.query.semesterId }).lean() : await currentSemesters();
    res.json({ semesters: sems.map(calendarOf) });
  } catch (err) { next(err); }
}

/** The next `days` days of classes: weekly classes expanded to dates (skipping closed days) plus makeup sessions. */
function upcomingFrom(regular, makeups, semesters, days = 7) {
  const today = tt.todayUTC();
  const semById = Object.fromEntries(semesters.map((s) => [String(s._id), s]));
  const out = [];
  for (let i = 0; i < days; i += 1) {
    const date = new Date(today.getTime() + i * tt.DAY_MS);
    for (const r of regular) {
      const sem = semById[String(r.semesterId)];
      if (r.day !== date.getUTCDay() || !sem || date < tt.dayDate(sem.startDate) || date > tt.dayDate(sem.endDate)) continue;
      const closed = tt.closedDay(sem, date);
      out.push({ ...r, date: tt.isoDay(date), cancelledFor: closed ? `${closed.type}: ${closed.name}` : null });
    }
  }
  const last = tt.isoDay(new Date(today.getTime() + (days - 1) * tt.DAY_MS));
  for (const m of makeups) if (m.date >= tt.isoDay(today) && m.date <= last && m.status !== 'Cancelled') out.push(m);
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin);
}

/** Free slots of a teacher: shift slots (of the shifts they teach in) with none of their classes. */
function freeSlots(regular, shifts) {
  const out = [];
  for (const name of shifts) {
    for (const day of SHIFTS[name].days) {
      const free = SHIFTS[name].slots.filter((s) => !regular.some((r) => r.day === day && overlaps(s.start, s.end, r.startMin, r.endMin)))
        .map((s) => ({ key: s.key, label: s.label, time: `${clock(s.start)}–${clock(s.end)}` }));
      out.push({ shift: name, day, name: DAY_NAMES[day], free });
    }
  }
  return out;
}

async function my(req, res, next) {
  try {
    const me = req.user.sub;
    const isTeacher = req.user.role === 'Teacher';
    // Round 1 (each round trip to the database costs ~75 ms): current terms, the person's own offerings in any live
    // term (narrowed to the current terms below) and, for a teacher, the merged classes they co-teach.
    const [semesters, own, coTaught] = await Promise.all([
      currentSemesters(),
      isTeacher
        ? CourseOffering.find({ teacherId: me, status: t({ $in: tt.LIVE_OFFERING }) }).select('_id semesterId').lean()
        : CourseEnrollment.find({ studentId: me, status: 'Enrolled' }).select('offeringId semesterId').lean(),
      isTeacher ? MergedClass.find({ teacherIds: me, status: 'Active' }).distinct('hostOfferingId') : [],
    ]);
    const semIds = new Set(semesters.map((s) => String(s._id)));
    const ownIds = [...new Set(own.filter((x) => semIds.has(String(x.semesterId))).map((x) => String(isTeacher ? x._id : x.offeringId)))];
    const from = new Date(tt.todayUTC().getTime() - 14 * tt.DAY_MS);
    const slotsOf = (ids) => Promise.all([
      ids.length ? ClassSchedule.find({ offeringId: t({ $in: ids }), ...ClassSchedule.visible() }).populate(SCHEDULE_POP).lean() : [],
      ids.length ? MakeupSession.find({ offeringId: t({ $in: ids }), date: t({ $gte: from }) }).populate(SCHEDULE_POP[0]).populate('roomId', 'roomNumber').sort({ date: 1, startMin: 1 }).lean() : [],
    ]);
    // Round 2: merged classes meet on their host offering's slot (the person's own offering may not be the host),
    // read together with the slots of the offerings already known.
    const firstIds = [...new Set([...ownIds, ...coTaught.map(String)])];
    const [hosts, [firstSchedules, firstMakeups]] = await Promise.all([
      ownIds.length ? MergedClass.find({ courseOfferingIds: t({ $in: ownIds }), status: 'Active' }).distinct('hostOfferingId') : [],
      slotsOf(firstIds),
    ]);
    const extra = [...new Set(hosts.map(String))].filter((id) => !firstIds.includes(id));
    const [moreSchedules, moreMakeups] = extra.length ? await slotsOf(extra) : [[], []];
    const schedules = [...firstSchedules, ...moreSchedules];
    const makeups = [...firstMakeups, ...moreMakeups].sort((a, b) => a.date - b.date || a.startMin - b.startMin);
    const regular = schedules.filter((s) => s.offeringId).map(scheduleView).sort((a, b) => a.day - b.day || a.startMin - b.startMin);
    const makeup = makeups.filter((m) => m.offeringId).map((m) => makeupView(m, req.user.role === 'Student' ? me : null));
    const shifts = [...new Set(schedules.map((s) => s.shift))];
    res.json({
      role: req.user.role,
      semesters: semesters.map((s) => ({ _id: s._id, name: s.name, current: tt.weekOf(s, tt.todayUTC()), totalWeeks: s.totalWeeks || 14 })),
      regular,
      makeup,
      upcoming: upcomingFrom(regular, makeup, semesters, 7),
      shifts: Object.fromEntries(Object.entries(SHIFTS).map(([k, v]) => [k, { days: v.days, slots: v.slots.map((s) => ({ ...s, time: `${clock(s.start)}–${clock(s.end)}` })) }])),
      ...(req.user.role === 'Teacher' ? { free: freeSlots(regular, shifts.length ? shifts : ['Regular']) } : {}),
    });
  } catch (err) { next(err); }
}

/** The signed-in student's own timetable in the printed layout: one block per current term, published classes only. */
async function mySheet(req, res, next) {
  try {
    const [semesters, settings] = await Promise.all([currentSemesters(), getSettings()]);
    const sheet = await studentSheets(req.user.sub, semesters);
    if (!sheet) return fail(res, 404, 'Student not found', 'NOT_FOUND');
    res.json({ university: settings?.universityName || 'Feham University', ...sheet });
  } catch (err) { next(err); }
}

/** The same sheet as an A4 landscape PDF (?semesterId when the student has courses in two current terms). */
async function mySheetPdf(req, res, next) {
  try {
    const [semesters, settings] = await Promise.all([currentSemesters(), getSettings()]);
    const sheet = await studentSheets(req.user.sub, semesters);
    const block = req.query.semesterId ? sheet?.terms.find((x) => String(x.term._id) === req.query.semesterId) : sheet?.terms[0];
    if (!block) return fail(res, 404, 'You have no courses in this term', 'NOT_FOUND');
    return sendTimetablePdf(res, {
      sheet: { program: block.program, semesters: [block.semester] }, term: block.term, numbers: [block.semester.number], student: sheet.student,
      university: String(settings?.universityName || 'Feham University').toUpperCase(),
    });
  } catch (err) { return next(err); }
}

/** The student's classes, makeup classes and exams as a calendar file (Google Calendar, Outlook, phones). */
async function myCalendarFile(req, res, next) {
  try {
    const semesters = await currentSemesters();
    const [sheet, enrolled] = await Promise.all([
      studentSheets(req.user.sub, semesters),
      CourseEnrollment.find({ studentId: req.user.sub, status: 'Enrolled', semesterId: t({ $in: semesters.map((s) => s._id) }) }).distinct('offeringId'),
    ]);
    const hosts = enrolled.length ? await MergedClass.find({ courseOfferingIds: t({ $in: enrolled }), status: 'Active' }).distinct('hostOfferingId') : [];
    const [makeups, exams] = await Promise.all([
      MakeupSession.find({ offeringId: t({ $in: [...enrolled, ...hosts] }), status: 'Scheduled' }).populate(SCHEDULE_POP[0]).populate('roomId', 'roomNumber').lean(),
      Exam.find({ offeringId: t({ $in: enrolled }) }).populate({ path: 'offeringId', select: 'catalogCourseId', populate: { path: 'catalogCourseId', select: 'code title' } }).lean(),
    ]);
    const stamp = ics.utc(new Date());
    const name = (c) => `${c?.code || ''} ${c?.title || ''}`.trim();
    const events = [
      ...(sheet?.terms || []).flatMap((x) => {
        const sem = semesters.find((s) => String(s._id) === String(x.term._id));
        return x.semester.rows.filter((r) => r.schedule).map((r) => ics.weekly({
          uid: `class-${r.schedule._id}@feham`, stamp, title: name(r.course), location: r.schedule.room ? `Room ${r.schedule.room.roomNumber}${r.schedule.room.building ? `, ${r.schedule.room.building}` : ''}` : '',
          description: [r.teacher?.name, r.section, x.term.name].filter(Boolean).join(' · '), day: r.schedule.day, startMin: r.schedule.startMin, endMin: r.schedule.endMin,
          start: sem.startDate, end: sem.endDate, closed: [...(sem.holidays || []), ...(sem.prepDays || [])].map((h) => h.date),
        }));
      }),
      ...makeups.map((m) => ics.single({ uid: `makeup-${m._id}@feham`, stamp, title: `Makeup class: ${name(m.offeringId?.catalogCourseId)}`, location: m.roomId ? `Room ${m.roomId.roomNumber}` : '', date: m.date, startMin: m.startMin, endMin: m.endMin })),
      ...exams.map((e) => ics.single({ uid: `exam-${e._id}@feham`, stamp, title: `${e.title}: ${name(e.offeringId?.catalogCourseId)}`, location: e.room || '', description: `${e.type} · ${e.totalMarks} marks`, startsAt: e.startsAt, endsAt: e.endsAt })),
    ].filter(Boolean);
    if (!events.length) return fail(res, 404, 'There is nothing to add to a calendar yet: no class time is published and no exam is scheduled', 'NOTHING_SCHEDULED');
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="feham-timetable.ics"');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(ics.calendarFile('Feham timetable', events));
  } catch (err) { return next(err); }
}

/** Static shift/slot definitions for forms. */
function slots(req, res) {
  res.json({
    shifts: Object.fromEntries(Object.entries(SHIFTS).map(([k, v]) => [k, {
      days: v.days.map((d) => ({ day: d, name: DAY_NAMES[d] })),
      slots: v.slots.map((s) => ({ ...s, time: `${clock(s.start)}–${clock(s.end)}` })),
      makeupBlocks: makeupBlocks(k).map((b) => ({ ...b, time: `${clock(b.start)}–${clock(b.end)}` })),
    }])),
  });
}

module.exports = {
  listClassrooms, createClassroom, updateClassroom, classroomSchedule,
  listSchedule, schedulableOfferings, grid, createSchedule, updateSchedule, deleteSchedule, publishSchedule, checkTime, autoSchedule,
  programSheet, programSheetPdf, autoGenerate, autopilot, mergeSuggestion,
  calendar, my, mySheet, mySheetPdf, myCalendarFile, slots, currentSemesters, inScope, scheduleView, makeupView, tellClass, SCHEDULE_POP,
};
