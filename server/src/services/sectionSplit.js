/**
 * One section per program semester is the default: every student of a cohort is placed in it and it takes every
 * course of the curriculum. Dividing a class is the office's decision, made here:
 *
 * - splitSection(): divides a section in two. The chosen share of its students (the second half by roll number or
 *   by name) moves to a new section, which gets its own copy of every live course. The office names both parts
 *   (e.g. "BSCS Sem 1" → "BSCS Sem 1 Morning" + "BSCS Sem 1 Evening"); nothing is lettered automatically.
 *   The moved students' enrollments move with them; each copy keeps the same teacher (through the normal allocation
 *   checks, so a teacher over the workload limit leaves that course unassigned) or starts without one.
 * - joinSections(): the reverse. Every student of the source section moves into the target; a course both take is
 *   then taught once (the source's copy is cancelled and kept as history: lectures, quizzes and marks are never
 *   deleted), a course only the source takes moves across. The emptied section is removed; the one that stays may
 *   be renamed at the same time (back to "BSCS Sem 1").
 *
 * Neither touches the timetable of the section that stays: new copies start unscheduled for Auto-generate.
 */
const mongoose = require('mongoose');
const ClassSection = require('../models/ClassSection');
const CourseOffering = require('../models/CourseOffering');
const CourseEnrollment = require('../models/CourseEnrollment');
const CourseAllocation = require('../models/CourseAllocation');
const ClassSchedule = require('../models/ClassSchedule');
const AdmissionApplication = require('../models/AdmissionApplication');
const StudentRecordEvent = require('../models/StudentRecordEvent');
const Course = require('../models/Course');
const User = require('../models/User');
const autoEnroll = require('./autoEnroll');
const ta = require('./teacherAcademics');
const mergedClasses = require('./mergedClasses');

const t = mongoose.trusted;
const LIVE = ['Planned', 'Active'];
const NAME_MAX = 60;
const str = (v) => (v == null ? '' : String(v._id || v));

class SectionError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const liveOfferingsOf = (sectionId) => CourseOffering.find({
  $or: [{ sectionId }, { sectionIds: sectionId }], status: t({ $in: LIVE }),
}).populate('catalogCourseId', 'code title creditHours').populate('teacherId', 'name').lean();

/** Students of a section in the order the split uses: roll number (numeric aware) or name. */
async function orderedStudents(sectionId, order) {
  const list = await User.find({ role: 'Student', sectionId }).select('name rollNumber registrationNo status currentSemester programId academicStatus sectionId').lean();
  const key = (s) => (order === 'name' ? s.name : (s.rollNumber || s.registrationNo || s.name)) || '';
  return list.sort((a, b) => String(key(a)).localeCompare(String(key(b)), undefined, { numeric: true, sensitivity: 'base' }));
}

/**
 * A section name the office typed: trimmed, 1–60 characters, and not used by another section of the same program
 * and term (case ignored; `except` are sections whose name may be reused, e.g. the section being renamed).
 */
async function checkName(raw, section, except = [], label = 'Section name') {
  const name = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!name) throw new SectionError(400, 'NAME_REQUIRED', `${label} is required`);
  if (name.length > NAME_MAX) throw new SectionError(400, 'VALIDATION_ERROR', `${label} must be at most ${NAME_MAX} characters`);
  const skip = new Set(except.map(str));
  const clash = (await ClassSection.find({ programId: section.programId, semesterId: section.semesterId }).select('name').lean())
    .find((s) => !skip.has(str(s._id)) && s.name.toLowerCase() === name.toLowerCase());
  if (clash) throw new SectionError(409, 'NAME_TAKEN', `A section named "${clash.name}" already exists this term`);
  return name;
}

/** Names the dialog offers (the office can type any other): the current name + " A" / " B" with the first free pair. */
async function suggestNames(section) {
  const taken = new Set((await ClassSection.find({ programId: section.programId, semesterId: section.semesterId, _id: t({ $ne: section._id }) })
    .select('name').lean()).map((s) => s.name.toLowerCase()));
  const base = section.name.trim();
  const pairs = [['A', 'B'], ['1', '2'], ['Morning', 'Evening']];
  const free = pairs.find(([a, b]) => !taken.has(`${base} ${a}`.toLowerCase()) && !taken.has(`${base} ${b}`.toLowerCase())) || pairs[0];
  return { keepName: `${base} ${free[0]}`, newName: `${base} ${free[1]}` };
}

/** What a split would do, for the confirmation dialog. */
async function splitPreview(sectionId, { order = 'roll' } = {}) {
  const section = await ClassSection.findById(sectionId).lean();
  if (!section) throw new SectionError(404, 'NOT_FOUND', 'Section not found');
  const [students, offerings, suggested] = await Promise.all([orderedStudents(section._id, order), liveOfferingsOf(section._id), suggestNames(section)]);
  return {
    section: { _id: section._id, name: section.name, shift: section.shift || 'Regular', semesterNumber: section.semesterNumber || 1, maxCapacity: section.maxCapacity, status: section.status },
    suggestedNames: suggested,
    students: students.length,
    suggested: Math.floor(students.length / 2),
    roster: students.map((s) => ({ _id: s._id, name: s.name, rollNumber: s.rollNumber || s.registrationNo || '' })),
    courses: offerings.map((o) => ({
      offeringId: o._id, code: o.catalogCourseId?.code || '', title: o.catalogCourseId?.title || '',
      teacher: o.teacherId ? { _id: o.teacherId._id, name: o.teacherId.name } : null, merged: !!o.mergedClassId,
    })),
  };
}

/** Takes students off an offering's LMS course (and its merged-class course) after their enrollment moved away. */
async function leaveLms(offering, studentIds) {
  if (!studentIds.length) return;
  if (offering.mergedClassId) {
    for (const id of studentIds) await mergedClasses.syncStudent(offering, id, false); // eslint-disable-line no-await-in-loop
  }
  if (!offering.lmsCourseId) return;
  // A course taught under one LMS course in several sections (same teacher) keeps the students who are still enrolled.
  const stay = new Set((await CourseEnrollment.find({
    studentId: t({ $in: studentIds }), status: 'Enrolled',
    offeringId: t({ $in: await CourseOffering.find({ lmsCourseId: offering.lmsCourseId, status: t({ $in: LIVE }) }).distinct('_id') }),
  }).distinct('studentId')).map(String));
  const leaving = studentIds.map(String).filter((id) => !stay.has(id));
  if (!leaving.length) return;
  await Course.updateOne({ _id: offering.lmsCourseId }, { $pull: { enrolledStudents: t({ $in: leaving }) } });
  await User.updateMany({ _id: t({ $in: leaving }) }, { $pull: { enrolledCourses: offering.lmsCourseId } });
}

async function logMoves(students, fromSection, toSection, remarks, by) {
  if (!students.length) return;
  const snap = (s, sectionId) => ({ semester: s.currentSemester ?? null, sectionId, programId: s.programId || null, status: s.academicStatus || 'Active' });
  try {
    await StudentRecordEvent.insertMany(students.map((s) => ({
      studentId: s._id, type: 'SectionChanged', from: snap(s, fromSection), to: snap(s, toSection), remarks, source: 'Section change', by: by || null,
    })), { ordered: false });
  } catch (err) {
    console.error('Section change log failed:', err.message);
  }
}

/**
 * Divides a section in two. moveCount students (the last ones in `order`) go to the new section.
 * newName: the new section's name (required); keepName: the staying part's name (default: unchanged).
 * keepTeachers: each new course gets the same teacher (normal allocation checks), otherwise none.
 */
async function splitSection({ sectionId, moveCount, order = 'roll', keepTeachers = true, keepName = null, newName: wanted = null, actor = null }) {
  const section = await ClassSection.findById(sectionId).lean();
  if (!section) throw new SectionError(404, 'NOT_FOUND', 'Section not found');
  if (section.status !== 'Active') throw new SectionError(400, 'SECTION_INACTIVE', `Section ${section.name} is ${section.status}; only an active section can be divided`);
  const students = await orderedStudents(section._id, order);
  if (students.length < 2) throw new SectionError(400, 'TOO_FEW_STUDENTS', `${section.name} has ${students.length} student(s); a section needs at least 2 to be divided`);
  const count = moveCount == null ? Math.floor(students.length / 2) : Number(moveCount);
  if (!Number.isInteger(count) || count < 1 || count > students.length - 1) {
    throw new SectionError(400, 'VALIDATION_ERROR', `Move between 1 and ${students.length - 1} of the ${students.length} students`);
  }
  const keepAs = keepName == null || !String(keepName).trim() ? section.name : await checkName(keepName, section, [section._id], 'Name of the staying part');
  const newName = await checkName(wanted, section, [], 'Name of the new section');
  if (keepAs.toLowerCase() === newName.toLowerCase()) throw new SectionError(400, 'SAME_NAME', 'Give the two parts different names');

  // 1. The new section, and the staying part's new name if the office gave one.
  if (keepAs !== section.name) await ClassSection.updateOne({ _id: section._id }, { $set: { name: keepAs } });
  let created;
  try {
    created = await ClassSection.create({
      sectionId: await autoEnroll.freshId(ClassSection, 'sectionId', 'SEC'), name: newName,
      programId: section.programId, sessionId: section.sessionId, semesterId: section.semesterId, semesterNumber: section.semesterNumber || 1,
      maxCapacity: section.maxCapacity || 50, shift: section.shift || 'Regular', status: 'Active',
    });
  } catch (err) {
    if (keepAs !== section.name) await ClassSection.updateOne({ _id: section._id }, { $set: { name: section.name } });
    if (err.code === 11000) throw new SectionError(409, 'DUPLICATE', `A section named ${newName} was just created; try again`);
    throw err;
  }

  // 2. A copy of every live course for the new section (same course, term and teaching type; no slot yet).
  const offerings = await liveOfferingsOf(section._id);
  const pairs = [];
  for (const o of offerings) {
    // eslint-disable-next-line no-await-in-loop
    const copy = await CourseOffering.create({
      offeringId: await autoEnroll.freshId(CourseOffering, 'offeringId', 'OFF'), catalogCourseId: o.catalogCourseId._id,
      sessionId: o.sessionId, semesterId: o.semesterId, programId: section.programId, sectionId: created._id, sectionIds: [created._id],
      teachingType: o.teachingType || 'Theory', status: 'Planned',
    });
    pairs.push({ from: o, to: copy });
  }

  // 3. The students and their enrollments move.
  const moving = students.slice(students.length - count);
  const ids = moving.map((s) => s._id);
  await User.updateMany({ _id: t({ $in: ids }) }, { $set: { sectionId: created._id } });
  let enrollmentsMoved = 0;
  for (const { from, to } of pairs) {
    // eslint-disable-next-line no-await-in-loop
    const r = await CourseEnrollment.updateMany(
      { offeringId: from._id, studentId: t({ $in: ids }), status: 'Enrolled' },
      { $set: { offeringId: to._id, sectionId: created._id } },
    );
    enrollmentsMoved += r.modifiedCount;
    await leaveLms(from, ids); // eslint-disable-line no-await-in-loop
  }
  // Other live enrollments of these students (e.g. a repeated course) now name their new section.
  await CourseEnrollment.updateMany({ studentId: t({ $in: ids }), sectionId: section._id, status: 'Enrolled' }, { $set: { sectionId: created._id } });

  // 4. Teachers.
  const kept = [];
  const unassigned = [];
  for (const { from, to } of pairs) {
    const course = { code: from.catalogCourseId?.code || '', title: from.catalogCourseId?.title || '' };
    if (!keepTeachers || !from.teacherId) { unassigned.push({ offeringId: to._id, ...course, reason: from.teacherId ? 'Left for you to assign' : 'The course had no teacher' }); continue; }
    try {
      // eslint-disable-next-line no-await-in-loop
      await ta.assignTeacher({ offeringId: to._id, teacherId: from.teacherId._id, actor });
      kept.push({ offeringId: to._id, ...course, teacher: from.teacherId.name });
    } catch (err) {
      if (!(err instanceof ta.AssignmentError)) throw err;
      unassigned.push({ offeringId: to._id, ...course, reason: err.message });
    }
  }
  await logMoves(moving, section._id, created._id, `${keepAs} divided: moved to ${newName}`, actor?._id);

  return {
    section: { _id: section._id, name: keepAs, students: students.length - count },
    newSection: { _id: created._id, name: newName, students: count },
    courses: pairs.length, enrollmentsMoved, kept, unassigned,
  };
}

/**
 * Moves every student of `sourceId` into `targetId` (same program, term, program semester and shift) and removes
 * the source section. A course both sections take is taught once from then on. `name`: optional new name of the
 * section that stays (e.g. back to "BSCS Sem 1").
 */
async function joinSections({ sourceId, targetId, name = null, actor = null }) {
  if (str(sourceId) === str(targetId)) throw new SectionError(400, 'SAME_SECTION', 'Choose two different sections');
  const [source, target] = await Promise.all([ClassSection.findById(sourceId).lean(), ClassSection.findById(targetId).lean()]);
  if (!source || !target) throw new SectionError(404, 'NOT_FOUND', 'Section not found');
  if (target.status !== 'Active') throw new SectionError(400, 'SECTION_INACTIVE', `Section ${target.name} is ${target.status}`);
  const same = (k) => str(source[k]) === str(target[k]);
  if (!same('programId') || !same('semesterId') || (source.semesterNumber || 1) !== (target.semesterNumber || 1)) {
    throw new SectionError(400, 'NOT_SAME_CLASS', 'Only sections of the same program, term and semester can be joined');
  }
  if ((source.shift || 'Regular') !== (target.shift || 'Regular')) {
    throw new SectionError(400, 'SHIFT_MISMATCH', `${source.name} is a ${source.shift || 'Regular'} section and ${target.name} a ${target.shift || 'Regular'} one`);
  }
  const [fromOfferings, intoOfferings] = await Promise.all([liveOfferingsOf(source._id), liveOfferingsOf(target._id)]);
  const rename = name == null || !String(name).trim() ? null : await checkName(name, target, [target._id, source._id], 'Name after joining');
  const merged = [...fromOfferings, ...intoOfferings].find((o) => o.mergedClassId);
  if (merged) {
    throw new SectionError(409, 'MERGED_CLASS', `${merged.catalogCourseId?.code || 'A course'} of these sections is taught in a merged class. Unmerge it on the timetable first.`);
  }

  // 1. Students.
  const students = await User.find({ role: 'Student', sectionId: source._id }).select('currentSemester programId academicStatus').lean();
  const ids = students.map((s) => s._id);
  await User.updateMany({ _id: t({ $in: ids }) }, { $set: { sectionId: target._id } });

  // 2. Courses.
  const byCourse = new Map(intoOfferings.map((o) => [str(o.catalogCourseId), o]));
  let joined = 0;
  let moved = 0;
  let slotsRemoved = 0;
  const retired = [];
  for (const o of fromOfferings) {
    const into = byCourse.get(str(o.catalogCourseId));
    if (!into) {
      // Only the source section takes it: the course itself moves.
      // eslint-disable-next-line no-await-in-loop
      await CourseOffering.updateOne({ _id: o._id }, { $set: { sectionId: target._id, sectionIds: [target._id] } });
      await CourseEnrollment.updateMany({ offeringId: o._id, sectionId: source._id }, { $set: { sectionId: target._id } }); // eslint-disable-line no-await-in-loop
      await CourseAllocation.updateMany({ offeringId: o._id, sectionId: source._id }, { $set: { sectionId: target._id } }); // eslint-disable-line no-await-in-loop
      moved += 1;
      continue;
    }
    // Both take it: the enrollments join the target's course, the source's copy is cancelled (its records stay on it).
    // eslint-disable-next-line no-await-in-loop
    const already = (await CourseEnrollment.find({ offeringId: into._id, status: 'Enrolled' }).distinct('studentId')).map(String);
    const rows = await CourseEnrollment.find({ offeringId: o._id, status: 'Enrolled' }).select('studentId').lean(); // eslint-disable-line no-await-in-loop
    const leaving = rows.map((r) => r.studentId);
    if (already.length) {
      // eslint-disable-next-line no-await-in-loop
      await CourseEnrollment.updateMany({ offeringId: o._id, status: 'Enrolled', studentId: t({ $in: already }) }, { $set: { status: 'Dropped' } });
    }
    // eslint-disable-next-line no-await-in-loop
    await CourseEnrollment.updateMany({ offeringId: o._id, status: 'Enrolled' }, { $set: { offeringId: into._id, sectionId: target._id } });
    if (str(o.lmsCourseId) !== str(into.lmsCourseId)) await leaveLms(o, leaving); // eslint-disable-line no-await-in-loop
    slotsRemoved += (await ClassSchedule.deleteMany({ offeringId: o._id })).deletedCount; // eslint-disable-line no-await-in-loop
    const active = await CourseAllocation.find({ offeringId: o._id, status: 'Active' }).select('teacherId instructorRole').lean(); // eslint-disable-line no-await-in-loop
    await CourseAllocation.updateMany({ offeringId: o._id, status: 'Active' }, { $set: { status: 'Cancelled' } }); // eslint-disable-line no-await-in-loop
    await CourseOffering.updateOne({ _id: o._id }, { $set: { status: 'Cancelled' } }); // eslint-disable-line no-await-in-loop
    // The teacher gives up the LMS course unless another live course of theirs still uses it.
    // eslint-disable-next-line no-await-in-loop
    if (o.lmsCourseId && o.teacherId && !(await CourseOffering.exists({ lmsCourseId: o.lmsCourseId, status: t({ $in: LIVE }) }))) {
      await ta.handOverLmsCourse(o, o.teacherId._id, null, actor?._id || null); // eslint-disable-line no-await-in-loop
    }
    retired.push({ code: o.catalogCourseId?.code || '', title: o.catalogCourseId?.title || '', teacher: o.teacherId?.name || null, teachers: active.length });
    joined += 1;
  }
  // The target's courses now carry the joined students on their LMS course too.
  for (const o of intoOfferings) await autoEnroll.syncOffering(o, actor?._id || null); // eslint-disable-line no-await-in-loop
  await CourseEnrollment.updateMany({ studentId: t({ $in: ids }), sectionId: source._id, status: 'Enrolled' }, { $set: { sectionId: target._id } });
  await AdmissionApplication.updateMany({ sectionId: source._id }, { $set: { sectionId: target._id } });

  // 3. The emptied section: removed, or archived under a new name when cancelled courses still point at it.
  let archived = false;
  if (await CourseOffering.exists({ $or: [{ sectionId: source._id }, { sectionIds: source._id }] })) {
    await ClassSection.updateOne({ _id: source._id }, { $set: { status: 'Archived', name: `${source.name} (joined ${source.sectionId})` } });
    archived = true;
  } else {
    await ClassSection.deleteOne({ _id: source._id });
  }
  const finalName = rename || target.name;
  if (rename && rename !== target.name) await ClassSection.updateOne({ _id: target._id }, { $set: { name: rename } });
  await logMoves(students, source._id, target._id, `${source.name} joined into ${finalName}`, actor?._id);
  return {
    section: { _id: target._id, name: finalName },
    removed: { _id: source._id, name: source.name, archived },
    students: ids.length, coursesJoined: joined, coursesMoved: moved, slotsRemoved, retired,
  };
}

module.exports = { splitSection, joinSections, splitPreview, checkName, SectionError };
