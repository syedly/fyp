/**
 * Automatic course enrollment from the academic structure:
 *   Faculty → Department → Degree Program → Semester (curriculum) → Courses.
 *
 * A student belongs to a class section (program + semester number + term). Every live offering taught to that
 * section is the student's course list, so the office never enrolls students one course at a time:
 * - offerSectionCurriculum(): a section gets one planned offering per active curriculum course of its semester;
 * - syncStudent(): a student is enrolled in all live offerings of their section, and auto-enrollments in
 *   offerings of a section they left are dropped (manual enrollments, e.g. a repeated course, are never touched);
 * - syncOffering(): every student of the offering's sections is enrolled (and LMS course membership follows);
 * - placeStudent(): picks the section of a program + semester (the emptiest one once the office has divided it),
 *   creating the first section when there is none. A cohort stays in one section until the office divides it.
 * Every function is idempotent: running it twice changes nothing the second time.
 */
const mongoose = require('mongoose');
const ClassSection = require('../models/ClassSection');
const CourseOffering = require('../models/CourseOffering');
const CourseEnrollment = require('../models/CourseEnrollment');
const ProgramCourse = require('../models/ProgramCourse');
const DegreeProgram = require('../models/DegreeProgram');
const Semester = require('../models/Semester');
const Course = require('../models/Course');
const User = require('../models/User');
const { nextSimpleId } = require('./idGen');

const t = mongoose.trusted;
const LIVE = ['Planned', 'Active'];
// A loaded document (not a bare id: a Mongoose ObjectId also has an `_id` getter that returns itself).
const isDoc = (x) => !!x && typeof x === 'object' && !(x instanceof mongoose.Types.ObjectId) && !!x._id;
const DEFAULT_SECTION_SIZE = 50;

const sectionsOfOffering = (o) => [o.sectionId, ...(o.sectionIds || [])].filter(Boolean).map((x) => String(x._id || x))
  .filter((x, i, a) => a.indexOf(x) === i);

/** Unique sequential id (services/idGen never hands out a number twice). */
const freshId = nextSimpleId;

/** Semesters running now (Active, else covering today, else the next Upcoming one). */
async function currentSemesters() {
  const active = await Semester.find({ status: 'Active' }).sort({ startDate: 1 }).lean();
  if (active.length) return active;
  const today = new Date();
  const covering = await Semester.find({ startDate: t({ $lte: today }), endDate: t({ $gte: today }), status: t({ $ne: 'Archived' }) }).lean();
  if (covering.length) return covering;
  const next = await Semester.findOne({ status: 'Upcoming' }).sort({ startDate: 1 }).lean();
  return next ? [next] : [];
}

/** Adds/removes a student on an offering's LMS teaching course (lectures, quizzes, attendance). */
async function lmsJoin(offering, studentId) {
  await require('./mergedClasses').syncStudent(offering, studentId, true);
  if (!offering.lmsCourseId) return;
  await Course.updateOne({ _id: offering.lmsCourseId }, { $addToSet: { enrolledStudents: studentId } });
  await User.updateOne({ _id: studentId }, { $addToSet: { enrolledCourses: offering.lmsCourseId } });
}
async function lmsLeave(offering, studentId) {
  await require('./mergedClasses').syncStudent(offering, studentId, false);
  if (!offering.lmsCourseId) return;
  await Course.updateOne({ _id: offering.lmsCourseId }, { $pull: { enrolledStudents: studentId } });
  await User.updateOne({ _id: studentId }, { $pull: { enrolledCourses: offering.lmsCourseId } });
}

/** Enrolls one student in one offering (no-op when already enrolled). Returns true when a row was created. */
async function enrollOne(offering, student, by, source = 'Auto') {
  const existing = await CourseEnrollment.findOne({ studentId: student._id, offeringId: offering._id, status: 'Enrolled' }).select('_id').lean();
  if (existing) { await lmsJoin(offering, student._id); return false; }
  try {
    await CourseEnrollment.create({
      enrollmentId: await freshId(CourseEnrollment, 'enrollmentId', 'ENR'), studentId: student._id, offeringId: offering._id,
      sessionId: offering.sessionId, semesterId: offering.semesterId, programId: offering.programId || student.programId || null,
      sectionId: student.sectionId || null, status: 'Enrolled', enrolledBy: by || null, source,
    });
  } catch (err) {
    if (err.code === 11000) return false; // enrolled by a parallel request
    throw err;
  }
  await lmsJoin(offering, student._id);
  return true;
}

/**
 * Creates the planned offerings of a section for its program semester; courses it already takes are skipped.
 * Returns { created, total } (total = active curriculum courses of that semester).
 */
async function offerSectionCurriculum(sectionOrId, semesterId = null) {
  const section = isDoc(sectionOrId) ? sectionOrId : await ClassSection.findById(sectionOrId).lean();
  if (!section || section.status !== 'Active') return { created: 0, total: 0 };
  const term = semesterId || section.semesterId;
  const rows = await ProgramCourse.find({ programId: section.programId, semesterNumber: section.semesterNumber || 1, status: 'Active' }).sort({ sortOrder: 1 }).lean();
  if (!rows.length) return { created: 0, total: 0 };
  const existing = await CourseOffering.find({
    semesterId: term, catalogCourseId: t({ $in: rows.map((r) => r.catalogCourseId) }),
    $or: [{ sectionId: section._id }, { sectionIds: section._id }], status: t({ $nin: ['Cancelled', 'Archived'] }),
  }).select('catalogCourseId').lean();
  const have = new Set(existing.map((o) => String(o.catalogCourseId)));
  let created = 0;
  for (const r of rows) {
    if (have.has(String(r.catalogCourseId))) continue;
    try {
      await CourseOffering.create({
        offeringId: await freshId(CourseOffering, 'offeringId', 'OFF'), catalogCourseId: r.catalogCourseId, sessionId: section.sessionId, semesterId: term,
        programId: section.programId, sectionId: section._id, sectionIds: [section._id], status: 'Planned', teachingType: 'Theory',
      });
      created += 1;
    } catch (err) {
      if (err.code !== 11000) throw err;
    }
  }
  return { created, total: rows.length };
}

/**
 * Brings one student's enrollments in line with their section. Returns { added, dropped, courses }.
 * Only live offerings are touched; finished semesters keep their history.
 */
async function syncStudent(studentId, by = null) {
  const student = await User.findById(studentId).select('_id role status sectionId programId').lean();
  if (!student || student.role !== 'Student') return { added: 0, dropped: 0, courses: 0 };
  // Section membership decides the course list; a suspended account keeps its enrollments (it just cannot log in).
  const sectionId = student.sectionId ? String(student.sectionId) : null;
  const offerings = sectionId
    ? await CourseOffering.find({ $or: [{ sectionId }, { sectionIds: sectionId }], status: t({ $in: LIVE }) }).lean()
    : [];
  let added = 0;
  if (student.status === 'Active') for (const o of offerings) if (await enrollOne(o, student, by)) added += 1;

  // Drop automatic enrollments in live offerings that are no longer taught to the student's section.
  const keep = new Set(offerings.map((o) => String(o._id)));
  const auto = await CourseEnrollment.find({ studentId: student._id, status: 'Enrolled', source: 'Auto' }).select('offeringId').lean();
  const stale = auto.filter((e) => !keep.has(String(e.offeringId)));
  let dropped = 0;
  if (stale.length) {
    const liveStale = await CourseOffering.find({ _id: t({ $in: stale.map((e) => e.offeringId) }), status: t({ $in: LIVE }) }).lean();
    for (const o of liveStale) {
      const r = await CourseEnrollment.updateOne({ studentId: student._id, offeringId: o._id, status: 'Enrolled', source: 'Auto' }, { $set: { status: 'Dropped' } });
      if (r.modifiedCount) { dropped += 1; await lmsLeave(o, student._id); }
    }
  }
  return { added, dropped, courses: offerings.length };
}

/** Enrolls every active student of an offering's sections; drops auto-enrollments of students who left them. */
async function syncOffering(offeringOrId, by = null) {
  const offering = isDoc(offeringOrId) ? offeringOrId : await CourseOffering.findById(offeringOrId).lean();
  if (!offering) return { added: 0, dropped: 0 };
  const sections = sectionsOfOffering(offering);
  let added = 0;
  let dropped = 0;
  const live = LIVE.includes(offering.status);
  const students = live && sections.length
    ? await User.find({ role: 'Student', status: 'Active', sectionId: t({ $in: sections }) }).select('_id sectionId programId').lean()
    : [];
  // Students already enrolled need no row; their LMS / merged-class membership is refreshed in bulk below.
  const enrolled = students.length
    ? new Set((await CourseEnrollment.find({ offeringId: offering._id, status: 'Enrolled' }).distinct('studentId')).map(String))
    : new Set();
  for (const s of students) if (!enrolled.has(String(s._id)) && await enrollOne(offering, s, by)) added += 1;
  if (live) {
    const members = sections.length ? await User.find({ role: 'Student', sectionId: t({ $in: sections }) }).distinct('_id') : [];
    const inSections = new Set(members.map(String));
    const auto = await CourseEnrollment.find({ offeringId: offering._id, status: 'Enrolled', source: 'Auto' }).select('studentId').lean();
    for (const e of auto) {
      if (inSections.has(String(e.studentId))) continue;
      await CourseEnrollment.updateOne({ _id: e._id }, { $set: { status: 'Dropped' } });
      await lmsLeave(offering, e.studentId);
      dropped += 1;
    }
  }
  // Everyone enrolled (manual rows too) belongs on the LMS course, e.g. after a teacher is allocated later.
  if (offering.mergedClassId) {
    const ids = await CourseEnrollment.find({ offeringId: offering._id, status: 'Enrolled' }).distinct('studentId');
    for (const id of ids) await require('./mergedClasses').syncStudent(offering, id, true);
  }
  if (offering.lmsCourseId) {
    const ids = await CourseEnrollment.find({ offeringId: offering._id, status: 'Enrolled' }).distinct('studentId');
    if (ids.length) {
      await Course.updateOne({ _id: offering.lmsCourseId }, { $addToSet: { enrolledStudents: { $each: ids } } });
      await User.updateMany({ _id: t({ $in: ids }) }, { $addToSet: { enrolledCourses: offering.lmsCourseId } });
    }
  }
  return { added, dropped };
}

/** Offers the curriculum to a section and enrolls all its students (used after structure changes). */
async function syncSection(sectionOrId, by = null) {
  const section = isDoc(sectionOrId) ? sectionOrId : await ClassSection.findById(sectionOrId).lean();
  if (!section) return { created: 0, added: 0 };
  const { created } = await offerSectionCurriculum(section);
  const offerings = await CourseOffering.find({ $or: [{ sectionId: section._id }, { sectionIds: section._id }], status: t({ $in: LIVE }) }).lean();
  let added = 0;
  for (const o of offerings) added += (await syncOffering(o, by)).added;
  return { created, added };
}

/** After a curriculum change: every active section of that program semester in the running terms gets the new courses. */
async function syncProgramSemester(programId, semesterNumber, by = null) {
  const terms = (await currentSemesters()).map((s) => s._id);
  const q = { programId, semesterNumber: Number(semesterNumber) || 1, status: 'Active' };
  if (terms.length) q.semesterId = t({ $in: terms });
  const sections = await ClassSection.find(q).lean();
  let created = 0;
  let added = 0;
  for (const s of sections) {
    const r = await syncSection(s, by);
    created += r.created;
    added += r.added;
  }
  return { sections: sections.length, created, added };
}

/** The name a program semester's one section gets when it is opened: "BSCS Sem 1". The office renames or divides it. */
const defaultSectionName = (code, semNo) => `${code} Sem ${Number(semNo) || 1}`;

/**
 * Section for a new/moved student of `programId` in degree semester `semesterNumber`: the running section with the
 * fewest students (one with a free seat first). Only when the program semester has no section yet is one created in
 * the current term: a full section is never divided automatically, the office divides it (services/sectionSplit).
 * Returns { section, created, overCapacity } or { error }.
 */
async function placeStudent(programId, semesterNumber, { ignoreStudentId = null, terms: forcedTerms = null } = {}) {
  const program = await DegreeProgram.findById(programId).select('code name totalSemesters status').lean();
  if (!program) return { error: 'Program not found' };
  const semNo = Number(semesterNumber) || 1;
  if (semNo > (program.totalSemesters || 8)) return { error: `${program.code} has ${program.totalSemesters || 8} semesters` };
  // forcedTerms: place into a given term (the next session at a rollover) instead of the running one.
  const terms = forcedTerms || await currentSemesters();
  if (!terms.length) return { error: 'There is no active or upcoming session. Add one under Academics → Sessions first.' };
  const termIds = terms.map((s) => s._id);
  const sections = await ClassSection.find({ programId, semesterNumber: semNo, status: 'Active', semesterId: t({ $in: termIds }) }).sort({ name: 1 }).lean();
  let best = null;
  for (const s of sections) {
    const q = { role: 'Student', status: 'Active', sectionId: s._id };
    if (ignoreStudentId) q._id = t({ $ne: ignoreStudentId });
    const count = await User.countDocuments(q);
    const full = count >= (s.maxCapacity || DEFAULT_SECTION_SIZE);
    if (!best || (best.full && !full) || (best.full === full && count < best.count)) best = { section: s, count, full };
  }
  if (best) return { section: best.section, created: false, overCapacity: best.full };

  // None yet: open the program semester's one section, "BSCS Sem 1" (an old section may hold that name: then "(2)"…).
  const term = terms[0];
  const taken = new Set((await ClassSection.find({ programId, semesterId: term._id }).select('name').lean()).map((s) => s.name.toLowerCase()));
  const base = defaultSectionName(program.code, semNo);
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${base} (${n})`;
  try {
    const section = await ClassSection.create({
      sectionId: await freshId(ClassSection, 'sectionId', 'SEC'), name, programId,
      sessionId: term.sessionId, semesterId: term._id, semesterNumber: semNo, maxCapacity: DEFAULT_SECTION_SIZE, shift: 'Regular', status: 'Active',
    });
    return { section: section.toObject(), created: true };
  } catch (err) {
    if (err.code === 11000) {
      const again = await ClassSection.findOne({ programId, semesterId: term._id, name }).lean();
      if (again) return { section: again, created: false };
    }
    throw err;
  }
}

module.exports = {
  offerSectionCurriculum, syncStudent, syncOffering, syncSection, syncProgramSemester, placeStudent, enrollOne, currentSemesters, freshId, defaultSectionName, LIVE,
};
