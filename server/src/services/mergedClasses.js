/**
 * Merged classes (cross-listed / combined course sections).
 *
 * - Validation: same academic year (session) and term (semester), live offerings, not in another active merge, the
 *   same teacher (or an approved co-teaching exception), the same or equivalent course, the same credit hours
 *   (theory + practical), and at most one timetable slot and room between them.
 * - Merging links the offerings (CourseOffering.mergedClassId), makes one combined LMS course (lectures,
 *   materials, assignments, quizzes, announcements, check-ins) with every enrolled student, and keeps one shared
 *   timetable entry (the host offering's). Nothing of the original offerings is copied or moved: enrollments,
 *   official registers, exam marks and results stay on each student's own offering.
 * - Unmerging (Dissolved) only removes the link; the combined course is archived with all its work.
 */
const mongoose = require('mongoose');
const MergedClass = require('../models/MergedClass');
const CourseOffering = require('../models/CourseOffering');
const CourseEnrollment = require('../models/CourseEnrollment');
const ClassSchedule = require('../models/ClassSchedule');
const Course = require('../models/Course');
const User = require('../models/User');
const { hasPermission } = require('../constants/permissions');
const { DAY_NAMES, clock } = require('../constants/timetable');

const t = mongoose.trusted;
const LIVE = ['Planned', 'Active'];
const LIVE_ENROLLMENT = ['Enrolled', 'Completed'];
const str = (v) => (v == null ? '' : String(v._id || v));
const isId = (v) => mongoose.isValidObjectId(v) && String(v).length === 24;
const uniq = (list) => [...new Set(list.map(str))].filter(Boolean);

class MergeError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const OFFERING_POP = [
  { path: 'catalogCourseId', select: 'code title creditHours theoryCreditHours labCreditHours departmentId', populate: { path: 'departmentId', select: 'name code' } },
  { path: 'programId', select: 'code name departmentId', populate: { path: 'departmentId', select: 'name code' } },
  { path: 'sectionId', select: 'name semesterNumber shift programId' },
  { path: 'sectionIds', select: 'name semesterNumber shift programId' },
  { path: 'semesterId', select: 'name sessionId startDate endDate status' },
  { path: 'sessionId', select: 'name' },
  { path: 'teacherId', select: 'name email' },
];

const sectionsOf = (o) => [o?.sectionId, ...(o?.sectionIds || [])].filter((s) => s && s._id)
  .filter((s, i, all) => all.findIndex((x) => str(x) === str(s)) === i);
const normTitle = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const programCode = (o) => o.programId?.code || o.programId?.name || '';
const sectionLabel = (o) => {
  const names = sectionsOf(o).map((s) => s.name);
  const p = programCode(o);
  return names.length ? names.map((n) => (p && !n.toUpperCase().startsWith(p.toUpperCase()) ? `${p}-${n}` : n)).join(', ') : (p || o.offeringId);
};
const scheduleText = (s) => (s ? `${DAY_NAMES[s.day]} ${clock(s.startMin)}–${clock(s.endMin)}${s.roomId?.roomNumber ? `, room ${s.roomId.roomNumber}` : ''}` : '');

/** Offering summary used by every merged-class screen. */
function offeringCard(o, schedule = null, students = 0) {
  const c = o.catalogCourseId || {};
  const secs = sectionsOf(o);
  return {
    _id: o._id, offeringId: o.offeringId, status: o.status,
    code: c.code || '', title: c.title || '', catalogCourseId: c._id || o.catalogCourseId,
    creditHours: c.creditHours ?? null, theory: c.theoryCreditHours ?? null, practical: c.labCreditHours ?? null,
    teacher: o.teacherId ? { _id: o.teacherId._id, name: o.teacherId.name, email: o.teacherId.email } : null,
    program: o.programId ? { _id: o.programId._id, code: o.programId.code, name: o.programId.name } : null,
    department: (c.departmentId || o.programId?.departmentId) ? {
      _id: (c.departmentId || o.programId.departmentId)._id, name: (c.departmentId || o.programId.departmentId).name, code: (c.departmentId || o.programId.departmentId).code,
    } : null,
    semesterNumber: secs[0]?.semesterNumber ?? null,
    sections: secs.map((s) => ({ _id: s._id, name: s.name })), label: sectionLabel(o),
    term: o.semesterId ? { _id: o.semesterId._id, name: o.semesterId.name } : null,
    session: o.sessionId ? { _id: o.sessionId._id, name: o.sessionId.name } : null,
    schedule: schedule ? {
      _id: schedule._id, day: schedule.day, dayName: DAY_NAMES[schedule.day], startMin: schedule.startMin, endMin: schedule.endMin,
      time: `${clock(schedule.startMin)}–${clock(schedule.endMin)}`, published: schedule.published !== false,
      room: schedule.roomId ? { _id: schedule.roomId._id, roomNumber: schedule.roomId.roomNumber, capacity: schedule.roomId.capacity } : null,
      text: scheduleText(schedule),
    } : null,
    students,
    mergedClassId: o.mergedClassId ? str(o.mergedClassId) : null,
  };
}

/** Offerings (populated) + their own schedules and enrolled counts, in the order asked. */
async function loadOfferings(ids) {
  const want = uniq(ids).filter(isId);
  if (!want.length) return [];
  const [rows, schedules, counts] = await Promise.all([
    CourseOffering.find({ _id: t({ $in: want }) }).populate(OFFERING_POP).lean(),
    ClassSchedule.find({ offeringId: t({ $in: want }) }).populate('roomId', 'roomNumber capacity').lean(),
    CourseEnrollment.aggregate([{ $match: { offeringId: { $in: want.map((id) => new mongoose.Types.ObjectId(id)) }, status: 'Enrolled' } }, { $group: { _id: '$offeringId', n: { $sum: 1 } } }]),
  ]);
  const byId = new Map(rows.map((o) => [str(o), o]));
  const sched = new Map(schedules.map((s) => [str(s.offeringId), s]));
  const n = new Map(counts.map((c) => [str(c._id), c.n]));
  return want.filter((id) => byId.has(id)).map((id) => ({ raw: byId.get(id), schedule: sched.get(id) || null, card: offeringCard(byId.get(id), sched.get(id) || null, n.get(id) || 0) }));
}

/** Enrolled students of offerings, with their own offering, program and section. */
async function rosterOf(offeringIds, { statuses = LIVE_ENROLLMENT } = {}) {
  const ids = uniq(offeringIds);
  if (!ids.length) return [];
  const [rows, offerings] = await Promise.all([
    CourseEnrollment.find({ offeringId: t({ $in: ids }), status: t({ $in: statuses }) })
      .populate('studentId', 'name email registrationNo').populate('programId', 'code name').populate('sectionId', 'name').lean(),
    CourseOffering.find({ _id: t({ $in: ids }) }).select('offeringId programId sectionId sectionIds catalogCourseId')
      .populate('programId', 'code name').populate('sectionId', 'name').populate('sectionIds', 'name').populate('catalogCourseId', 'code').lean(),
  ]);
  const offById = new Map(offerings.map((o) => [str(o), o]));
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    if (!r.studentId) continue;
    const key = `${str(r.studentId)}|${str(r.offeringId)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const o = offById.get(str(r.offeringId));
    const program = r.programId || o?.programId || null;
    const section = r.sectionId || o?.sectionId || null;
    out.push({
      _id: r.studentId._id, name: r.studentId.name, email: r.studentId.email, registrationNo: r.studentId.registrationNo || '',
      offeringId: r.offeringId, offeringCode: o?.offeringId || '', courseCode: o?.catalogCourseId?.code || '', enrollmentStatus: r.status,
      program: program ? { _id: program._id, code: program.code, name: program.name } : null,
      section: section ? { _id: section._id, name: section.name } : null,
    });
  }
  return out.sort((a, b) => (a.program?.code || '').localeCompare(b.program?.code || '') || (a.section?.name || '').localeCompare(b.section?.name || '') || a.name.localeCompare(b.name));
}

/** Students per program and per offering (for the preview and the detail page). */
function breakdownOf(cards, roster) {
  const byProgram = new Map();
  for (const c of cards) {
    const k = c.program?.code || 'No program';
    if (!byProgram.has(k)) byProgram.set(k, { program: c.program, department: c.department, offerings: 0, sections: [], students: 0 });
    const b = byProgram.get(k);
    b.offerings += 1;
    b.sections.push(...c.sections.map((s) => s.name));
  }
  const studentsOf = new Map();
  for (const r of roster) studentsOf.set(str(r.offeringId), (studentsOf.get(str(r.offeringId)) || 0) + 1);
  for (const c of cards) {
    const b = byProgram.get(c.program?.code || 'No program');
    b.students += studentsOf.has(str(c._id)) ? studentsOf.get(str(c._id)) : c.students;
  }
  return [...byProgram.values()].map((b) => ({ ...b, sections: [...new Set(b.sections)] }));
}

/**
 * Validates a set of offerings as one merged class. Returns { problems, warnings, host, schedule, cards, ... };
 * `problems` block the merge. `mergeId` = the class being edited (its own offerings are not "already merged").
 */
async function evaluate(offeringIds, { coTeaching = null, equivalence = null, actor = null, mergeId = null } = {}) {
  const loaded = await loadOfferings(offeringIds);
  const problems = [];
  const warnings = [];
  const add = (list, code, message, extra = {}) => list.push({ code, message, ...extra });
  const asked = uniq(offeringIds);
  if (asked.length !== loaded.length) add(problems, 'OFFERING_NOT_FOUND', 'One or more selected offerings no longer exist');
  if (loaded.length < 2) add(problems, 'TOO_FEW_OFFERINGS', 'Choose at least two course offerings to merge');
  const raws = loaded.map((l) => l.raw);
  const cards = loaded.map((l) => l.card);
  if (loaded.length) {
    const first = raws[0];
    if (raws.some((o) => str(o.sessionId) !== str(first.sessionId))) add(problems, 'YEAR_MISMATCH', 'All offerings must be in the same academic year (session)');
    if (raws.some((o) => str(o.semesterId) !== str(first.semesterId))) add(problems, 'TERM_MISMATCH', 'All offerings must be in the same academic term');
    for (const c of cards) {
      if (!LIVE.includes(c.status)) add(problems, 'OFFERING_INACTIVE', `${c.code} ${c.label} is ${String(c.status).toLowerCase()}; only planned or active offerings can be merged`, { offeringId: c._id });
      if (c.mergedClassId && c.mergedClassId !== str(mergeId)) add(problems, 'ALREADY_MERGED', `${c.code} ${c.label} is already part of another merged class`, { offeringId: c._id });
    }
    // Teacher
    const noTeacher = cards.filter((c) => !c.teacher);
    if (noTeacher.length) add(problems, 'NO_TEACHER', `Assign a teacher first: ${noTeacher.map((c) => `${c.code} ${c.label}`).join(', ')}`);
    const teachers = uniq(cards.filter((c) => c.teacher).map((c) => c.teacher._id));
    if (teachers.length > 1) {
      if (!coTeaching?.approved) add(problems, 'TEACHER_MISMATCH', 'The offerings have different teachers. Assign the same teacher, or approve co-teaching with a reason.', { teachers: cards.filter((c) => c.teacher).map((c) => c.teacher.name) });
      else if (actor && !hasPermission(actor, 'admin.merged.coteach')) add(problems, 'COTEACH_PERMISSION', 'You do not have permission to approve co-teaching (Merged Classes: Approve Co-teaching)');
      else if (String(coTeaching.reason || '').trim().length < 3) add(problems, 'COTEACH_REASON', 'Give a reason for the co-teaching exception');
      else add(warnings, 'CO_TEACHING', 'Different teachers will co-teach this class (authorized exception)');
    }
    // Content
    const catalogs = uniq(cards.map((c) => c.catalogCourseId));
    if (catalogs.length > 1) {
      const titles = new Set(cards.map((c) => normTitle(c.title)));
      if (titles.size === 1) add(warnings, 'EQUIVALENT_COURSES', `Different course codes with the same title (${[...new Set(cards.map((c) => c.code))].join(', ')}) are treated as equivalent content`);
      else if (equivalence?.confirmed && String(equivalence.reason || '').trim().length >= 3) add(warnings, 'EQUIVALENCE_CONFIRMED', 'Different courses confirmed as equivalent content');
      else add(problems, 'CONTENT_MISMATCH', `The courses differ (${[...new Set(cards.map((c) => `${c.code} ${c.title}`))].join(' / ')}). Only the same or equivalent courses can be merged; confirm equivalence with a reason if they are.`);
    }
    // Credit hours
    const credits = new Set(cards.map((c) => `${c.creditHours}|${c.theory ?? ''}|${c.practical ?? ''}`));
    if (credits.size > 1) add(problems, 'CREDIT_MISMATCH', `Credit hours differ: ${cards.map((c) => `${c.code} ${c.creditHours ?? '?'} (${c.theory ?? 0}+${c.practical ?? 0})`).join(', ')}`);
  }
  // Timetable: at most one distinct slot + room.
  const scheduled = loaded.filter((l) => l.schedule);
  const slotKey = (s) => `${s.day}|${s.startMin}|${s.endMin}`;
  const fullKey = (s) => `${slotKey(s)}|${str(s.roomId)}`;
  let schedule = null;
  let duplicates = [];
  if (scheduled.length) {
    const slots = new Set(scheduled.map((l) => slotKey(l.schedule)));
    const fulls = new Set(scheduled.map((l) => fullKey(l.schedule)));
    if (slots.size > 1) {
      add(problems, 'SCHEDULE_MISMATCH', `The offerings meet at different times: ${scheduled.map((l) => `${l.card.code} ${l.card.label}: ${scheduleText(l.schedule)}`).join('; ')}. Move them to one slot first, or remove the extra timetable entries.`);
    } else if (fulls.size > 1) {
      add(problems, 'ROOM_MISMATCH', `The offerings meet at the same time in different rooms: ${scheduled.map((l) => `${l.card.code} ${l.card.label}: room ${l.schedule.roomId?.roomNumber || '?'}`).join('; ')}. A merged class uses one room.`);
    } else {
      schedule = scheduled[0].schedule;
      duplicates = scheduled.slice(1).map((l) => l.schedule);
    }
  }
  if (mergeId) {
    // Editing: keep the current host's slot as the shared one when it exists.
    const current = await MergedClass.findById(mergeId).select('hostOfferingId').lean();
    const hostSched = current && scheduled.find((l) => str(l.raw) === str(current.hostOfferingId));
    if (hostSched && !problems.some((p) => ['SCHEDULE_MISMATCH', 'ROOM_MISMATCH'].includes(p.code))) {
      schedule = hostSched.schedule;
      duplicates = scheduled.filter((l) => l !== hostSched).map((l) => l.schedule);
    }
  }
  const host = schedule ? raws.find((o) => str(o) === str(schedule.offeringId)) : raws[0] || null;
  const roster = await rosterOf(raws.map((o) => o._id), { statuses: ['Enrolled'] });
  const totalStudents = new Set(roster.map((r) => str(r._id))).size;
  const twice = roster.length - totalStudents;
  if (twice > 0) add(warnings, 'SHARED_STUDENTS', `${twice} student(s) are enrolled in more than one of these offerings; they are counted once`);
  if (schedule?.roomId?.capacity && schedule.roomId.capacity < totalStudents) {
    add(warnings, 'ROOM_CAPACITY', `Room ${schedule.roomId.roomNumber} seats ${schedule.roomId.capacity}; the combined class has ${totalStudents} students. Move the class to a larger room in the timetable.`);
  }
  if (!schedule && loaded.length >= 2) add(warnings, 'NOT_SCHEDULED', 'None of the offerings is on the timetable yet; schedule the combined class once after merging');
  return {
    ok: !problems.length, problems, warnings, cards, raws, host, schedule, duplicates, roster, totalStudents,
    breakdown: breakdownOf(cards, roster),
    teacherIds: uniq(cards.filter((c) => c.teacher).map((c) => c.teacher._id)),
    sectionIds: uniq(raws.flatMap((o) => sectionsOf(o).map((s) => s._id))),
    label: cards.map((c) => c.label).join(' + '),
  };
}

async function nextCode() {
  const year = new Date().getFullYear();
  const count = await MergedClass.countDocuments();
  for (let i = 1; i <= 20; i += 1) {
    const code = `MRG-${year}-${String(count + i).padStart(3, '0')}`;
    // eslint-disable-next-line no-await-in-loop
    if (!(await MergedClass.exists({ mergedClassCode: code }))) return code;
  }
  return `MRG-${year}-${Date.now().toString(36).toUpperCase()}`;
}

const fail = (ev) => {
  const p = ev.problems[0];
  const status = ['ALREADY_MERGED', 'SCHEDULE_MISMATCH', 'ROOM_MISMATCH', 'TEACHER_MISMATCH'].includes(p.code) ? 409 : p.code === 'COTEACH_PERMISSION' ? 403 : 400;
  return new MergeError(status, p.code, p.message, { problems: ev.problems, warnings: ev.warnings });
};

/** Links offerings to the class only where they are still free (two admins merging at once cannot both win). */
async function claimOfferings(mc, ids) {
  if (!ids.length) return;
  const r = await CourseOffering.updateMany({ _id: t({ $in: ids }), mergedClassId: null }, { $set: { mergedClassId: mc._id } });
  if (r.modifiedCount !== ids.length) {
    await CourseOffering.updateMany({ _id: t({ $in: ids }), mergedClassId: mc._id }, { $set: { mergedClassId: null } });
    throw new MergeError(409, 'ALREADY_MERGED', 'One of the offerings was just merged into another class; reload and try again');
  }
}

async function joinCourse(courseId, studentIds) {
  const ids = uniq(studentIds);
  if (!courseId || !ids.length) return;
  await Course.updateOne({ _id: courseId }, { $addToSet: { enrolledStudents: { $each: ids } } });
  await User.updateMany({ _id: t({ $in: ids }) }, { $addToSet: { enrolledCourses: courseId } });
}
async function leaveCourse(courseId, studentIds) {
  const ids = uniq(studentIds);
  if (!courseId || !ids.length) return;
  await Course.updateOne({ _id: courseId }, { $pull: { enrolledStudents: t({ $in: ids }) } });
  await User.updateMany({ _id: t({ $in: ids }) }, { $pull: { enrolledCourses: courseId } });
}

/** Removes the extra (identical) timetable entries so the room is booked once; they are kept on the class record. */
async function dropDuplicateSchedules(mc, duplicates) {
  if (!duplicates.length) return;
  mc.removedSchedules.push(...duplicates.map((s) => ({ ...s, roomId: str(s.roomId), removedAt: new Date() })));
  await ClassSchedule.deleteMany({ _id: t({ $in: duplicates.map((s) => s._id) }) });
}

/** Creates a merged class. Throws MergeError when the offerings cannot be merged. */
async function createMerge({ offeringIds, title, coTeaching, equivalence, actor }) {
  const ev = await evaluate(offeringIds, { coTeaching, equivalence, actor });
  if (!ev.ok) throw fail(ev);
  const host = ev.host;
  const first = ev.cards.find((c) => str(c._id) === str(host)) || ev.cards[0];
  const mc = new MergedClass({
    mergedClassCode: await nextCode(),
    title: String(title || '').trim() || `${first.code} ${first.title} (Combined)`,
    sessionId: host.sessionId._id || host.sessionId, semesterId: host.semesterId._id || host.semesterId,
    courseOfferingIds: ev.raws.map((o) => o._id), teacherIds: ev.teacherIds, hostOfferingId: host._id,
    scheduleId: ev.schedule?._id || null, roomId: ev.schedule?.roomId?._id || null,
    sectionIds: ev.sectionIds, label: ev.label, totalStudents: ev.totalStudents,
    coTeaching: ev.teacherIds.length > 1 ? { approved: true, reason: String(coTeaching?.reason || '').trim(), by: actor?._id || null, at: new Date() } : undefined,
    equivalence: ev.warnings.some((w) => w.code === 'EQUIVALENCE_CONFIRMED') ? { confirmed: true, reason: String(equivalence.reason || '').trim() } : undefined,
    createdBy: actor?._id || null, history: [{ action: 'merged', note: ev.label, by: actor?._id || null }],
  });
  await mc.validate();
  await claimOfferings(mc, ev.raws.map((o) => str(o)));
  try {
    const owner = host.teacherId?._id || host.teacherId;
    const lms = await Course.create({
      title: `${first.code} ${first.title} — Combined (${ev.label})`.slice(0, 200),
      description: `Merged class ${mc.mergedClassCode}: ${ev.label}. Work here is recorded against each student's own course offering.`,
      teacherId: owner, mergedClassId: mc._id,
    });
    mc.lmsCourseId = lms._id;
    await User.updateOne({ _id: owner }, { $addToSet: { teachingCourses: lms._id } });
    await joinCourse(lms._id, ev.roster.map((r) => r._id));
    await dropDuplicateSchedules(mc, ev.duplicates);
    await mc.save();
  } catch (err) {
    await CourseOffering.updateMany({ mergedClassId: mc._id }, { $set: { mergedClassId: null } });
    if (mc.lmsCourseId) await Course.deleteOne({ _id: mc.lmsCourseId, mergedClassId: mc._id });
    throw err;
  }
  return { mergedClass: mc, evaluation: ev };
}

/** Title / co-teaching / add or remove offerings. The host offering (with the shared slot) cannot be removed. */
async function updateMerge(mc, { title, addOfferingIds = [], removeOfferingIds = [], coTeaching, equivalence, actor }) {
  if (mc.status !== 'Active') throw new MergeError(409, 'MERGE_DISSOLVED', 'This merged class was unmerged and cannot be edited');
  const current = uniq(mc.courseOfferingIds);
  const add = uniq(addOfferingIds).filter((id) => !current.includes(id));
  const remove = uniq(removeOfferingIds).filter((id) => current.includes(id));
  if (remove.includes(str(mc.hostOfferingId)) && mc.scheduleId) {
    throw new MergeError(409, 'HOST_OFFERING', 'This offering holds the shared timetable slot. Unmerge the class instead, or remove the other offerings.');
  }
  const next = [...current.filter((id) => !remove.includes(id)), ...add];
  const membersChange = add.length || remove.length || coTeaching !== undefined || equivalence !== undefined;
  let ev = null;
  if (membersChange) {
    ev = await evaluate(next, {
      coTeaching: coTeaching ?? (mc.coTeaching?.approved ? { approved: true, reason: mc.coTeaching.reason } : null),
      equivalence: equivalence ?? (mc.equivalence?.confirmed ? { confirmed: true, reason: mc.equivalence.reason } : null),
      actor, mergeId: mc._id,
    });
    if (!ev.ok) throw fail(ev);
  }
  if (title !== undefined && String(title).trim()) mc.title = String(title).trim().slice(0, 160);
  if (ev) {
    await claimOfferings(mc, add);
    if (remove.length) {
      await CourseOffering.updateMany({ _id: t({ $in: remove }), mergedClassId: mc._id }, { $set: { mergedClassId: null } });
      mc.formerOfferingIds = uniq([...(mc.formerOfferingIds || []), ...remove]);
      // Students who leave the class keep their records; they no longer get its new work.
      const leaving = (await rosterOf(remove, { statuses: ['Enrolled'] })).map((r) => str(r._id));
      const staying = new Set(ev.roster.map((r) => str(r._id)));
      await leaveCourse(mc.lmsCourseId, leaving.filter((id) => !staying.has(id)));
    }
    if (add.length) await joinCourse(mc.lmsCourseId, ev.roster.filter((r) => add.includes(str(r.offeringId))).map((r) => r._id));
    if (!str(mc.hostOfferingId) || remove.includes(str(mc.hostOfferingId))) mc.hostOfferingId = ev.host._id;
    if (ev.schedule && !mc.scheduleId) {
      mc.hostOfferingId = ev.schedule.offeringId;
      mc.scheduleId = ev.schedule._id;
      mc.roomId = ev.schedule.roomId?._id || null;
    }
    await dropDuplicateSchedules(mc, ev.duplicates);
    mc.courseOfferingIds = ev.raws.map((o) => o._id);
    mc.teacherIds = ev.teacherIds;
    mc.sectionIds = ev.sectionIds;
    mc.label = ev.label;
    mc.totalStudents = ev.totalStudents;
    if (ev.teacherIds.length > 1) mc.coTeaching = { approved: true, reason: String((coTeaching || mc.coTeaching)?.reason || '').trim(), by: actor?._id || null, at: new Date() };
    else mc.coTeaching = { approved: false, reason: '', by: null };
    const notes = [add.length ? `added ${ev.cards.filter((c) => add.includes(str(c._id))).map((c) => c.label).join(', ')}` : '', remove.length ? `removed ${remove.length} offering(s)` : ''].filter(Boolean).join('; ');
    mc.history.push({ action: 'edited', note: notes || 'settings changed', by: actor?._id || null });
  } else {
    mc.history.push({ action: 'renamed', note: mc.title, by: actor?._id || null });
  }
  mc.updatedBy = actor?._id || null;
  await mc.save();
  return { mergedClass: mc, evaluation: ev };
}

/** Unmerge: every record stays; the offerings go back to their own pages; the combined course is archived. */
async function dissolveMerge(mc, { reason = '', actor }) {
  if (mc.status !== 'Active') throw new MergeError(409, 'MERGE_DISSOLVED', 'This merged class is already unmerged');
  await CourseOffering.updateMany({ _id: t({ $in: mc.courseOfferingIds }), mergedClassId: mc._id }, { $set: { mergedClassId: null } });
  if (mc.lmsCourseId) await Course.updateOne({ _id: mc.lmsCourseId }, { $set: { archivedAt: new Date() } });
  mc.status = 'Dissolved';
  mc.dissolvedAt = new Date();
  mc.dissolvedBy = actor?._id || null;
  mc.dissolveReason = String(reason || '').trim();
  mc.history.push({ action: 'unmerged', note: mc.dissolveReason, by: actor?._id || null });
  await mc.save();
  // Offerings other than the host have no timetable slot of their own now.
  const scheduled = new Set((await ClassSchedule.find({ offeringId: t({ $in: mc.courseOfferingIds }) }).select('offeringId').lean()).map((s) => str(s.offeringId)));
  return { needsSchedule: mc.courseOfferingIds.map(str).filter((id) => !scheduled.has(id)) };
}

/* ───────── Lookups used by other modules ───────── */

/** The active merged class of an offering (lean) or null. */
async function activeMergeOf(offering) {
  const id = offering?.mergedClassId ? str(offering.mergedClassId) : null;
  if (!id) return null;
  return MergedClass.findOne({ _id: id, status: 'Active' }).lean();
}

/** When the host offering's timetable entry is created, moved or deleted, keep the class's slot and room in step. */
async function syncSchedule(offeringId) {
  const o = await CourseOffering.findById(offeringId).select('mergedClassId').lean();
  const mc = await activeMergeOf(o);
  if (!mc || str(mc.hostOfferingId) !== str(offeringId)) return;
  const s = await ClassSchedule.findOne({ offeringId }).select('_id roomId').lean();
  await MergedClass.updateOne({ _id: mc._id }, { $set: { scheduleId: s?._id || null, roomId: s?.roomId || null } });
}

/** A student joined / left an offering: keep the combined course of its active merged class in step. */
async function syncStudent(offering, studentId, joined) {
  const mc = await activeMergeOf(offering);
  if (!mc?.lmsCourseId) return;
  if (joined) await joinCourse(mc.lmsCourseId, [studentId]);
  else {
    const still = await CourseEnrollment.exists({ studentId, offeringId: t({ $in: mc.courseOfferingIds }), status: 'Enrolled' });
    if (!still) await leaveCourse(mc.lmsCourseId, [studentId]);
  }
}

/** For a combined course: { mergedClass, offeringOf(studentId) } (cached per call); null for ordinary courses. */
async function combinedContext(course) {
  const id = course?.mergedClassId ? str(course.mergedClassId) : null;
  if (!id) return null;
  const mc = await MergedClass.findById(id).lean();
  if (!mc) return null;
  const ids = uniq([...mc.courseOfferingIds, ...(mc.formerOfferingIds || [])]);
  const rows = await CourseEnrollment.find({ offeringId: t({ $in: ids }), status: t({ $in: [...LIVE_ENROLLMENT, 'Dropped', 'Withdrawn'] }) })
    .select('studentId offeringId status').sort({ status: 1 }).lean();
  const of = new Map();
  // Prefer a live enrollment in a current member offering.
  const rank = (r) => (mc.courseOfferingIds.map(str).includes(str(r.offeringId)) ? 0 : 2) + (LIVE_ENROLLMENT.includes(r.status) ? 0 : 1);
  for (const r of rows.sort((a, b) => rank(a) - rank(b))) if (!of.has(str(r.studentId))) of.set(str(r.studentId), str(r.offeringId));
  return { mergedClass: mc, offeringOf: (sid) => of.get(str(sid)) || null, members: mc.courseOfferingIds.map(str) };
}

/** Is an assignment / quiz meant for a student's offering? (no targets = everyone) */
function isTargeted(item, offeringId) {
  const list = (item?.targetOfferingIds || []).map(str);
  if (!list.length) return true;
  return !!offeringId && list.includes(str(offeringId));
}

/**
 * Parses targetOfferingIds from a request (array, JSON text or comma list) for `course`. Throws MergeError when the
 * course is not combined or an id is not one of its offerings. Returns undefined when the field was not sent.
 */
async function parseTargets(course, raw) {
  if (raw === undefined || raw === null) return undefined;
  let list = raw;
  if (typeof raw === 'string') {
    const s = raw.trim();
    if (!s || s === 'all') list = [];
    else if (s.startsWith('[')) {
      try { list = JSON.parse(s); } catch { throw new MergeError(400, 'VALIDATION_ERROR', 'targetOfferingIds: must be a list of offering ids'); }
    } else list = s.split(',');
  }
  if (!Array.isArray(list)) throw new MergeError(400, 'VALIDATION_ERROR', 'targetOfferingIds: must be a list of offering ids');
  const ids = uniq(list.map((v) => String(v).trim()));
  if (!ids.length) return [];
  if (!course?.mergedClassId) throw new MergeError(400, 'NOT_COMBINED', 'Programs and sections can only be chosen in a merged class');
  const mc = await MergedClass.findById(course.mergedClassId).select('courseOfferingIds').lean();
  const members = new Set((mc?.courseOfferingIds || []).map(str));
  if (ids.some((id) => !members.has(id))) throw new MergeError(400, 'INVALID_TARGET', 'Choose programs/sections of this merged class only');
  return ids.length === members.size ? [] : ids;
}

module.exports = {
  MergeError, OFFERING_POP, LIVE, offeringCard, loadOfferings, rosterOf, breakdownOf, evaluate,
  createMerge, updateMerge, dissolveMerge, activeMergeOf, syncSchedule, syncStudent, combinedContext, isTargeted, parseTargets,
  sectionLabel, scheduleText,
};
