/**
 * Timetable autopilot: the steps the office would otherwise do by hand before a degree's timetable can be generated.
 *
 * - openSemesters(): a program semester without a section this term (e.g. no students have reached semester 5 yet)
 *   gets its one section, "BSSE Sem 5", which takes every course of that semester's curriculum (autoEnroll.syncSection).
 *   A semester with no curriculum course is left closed.
 * - assignMissingTeachers(): every live course of the program's sections that has no teacher gets the best eligible
 *   one, ranked exactly as on the Assign Teachers screen (department / faculty fit, matching specialties, lighter load
 *   first) and assigned through teacherAcademics.assignTeacher, so eligibility, duplicates and the workload limit are
 *   enforced as usual. A teacher whose limit would be passed is skipped; nothing is overridden.
 *
 * Generating the timetable itself stays in the timetable controller (merge + place, as drafts); nothing here publishes.
 */
const mongoose = require('mongoose');
const ClassSection = require('../models/ClassSection');
const CourseOffering = require('../models/CourseOffering');
const CourseAllocation = require('../models/CourseAllocation');
const ProgramCourse = require('../models/ProgramCourse');
const autoEnroll = require('./autoEnroll');
const ta = require('./teacherAcademics');

const t = mongoose.trusted;
const str = (v) => (v == null ? '' : String(v._id || v));
const CANDIDATES = 8;

/** Opens the one section of each listed program semester that has none in `semester` (term). */
async function openSemesters({ program, semester, numbers, by = null }) {
  const total = program.totalSemesters || 8;
  const wanted = [...new Set((numbers || []).map(Number))].filter((n) => Number.isInteger(n) && n >= 1 && n <= total).sort((a, b) => a - b);
  const existing = await ClassSection.find({ programId: program._id, semesterId: semester._id }).select('name semesterNumber status').lean();
  const taken = new Set(existing.map((s) => s.name.toLowerCase()));
  const withCourses = new Set((await ProgramCourse.find({ programId: program._id, status: 'Active' }).distinct('semesterNumber')).map(Number));
  const opened = [];
  const skipped = [];
  for (const n of wanted) {
    if (existing.some((s) => s.status === 'Active' && (s.semesterNumber || 1) === n)) { skipped.push({ number: n, reason: 'Already has a section' }); continue; }
    // A semester with nothing to teach yet is left closed: add its courses to the curriculum first.
    if (!withCourses.has(n)) { skipped.push({ number: n, reason: 'No curriculum course for this semester yet' }); continue; }
    const base = autoEnroll.defaultSectionName(program.code, n);
    let name = base;
    for (let k = 2; taken.has(name.toLowerCase()); k += 1) name = `${base} (${k})`;
    taken.add(name.toLowerCase());
    let section;
    try {
      // eslint-disable-next-line no-await-in-loop
      section = await ClassSection.create({
        sectionId: await autoEnroll.freshId(ClassSection, 'sectionId', 'SEC'), name, programId: program._id, sessionId: semester.sessionId,
        semesterId: semester._id, semesterNumber: n, maxCapacity: 50, shift: 'Regular', status: 'Active',
      });
    } catch (err) {
      if (err.code === 11000) { skipped.push({ number: n, reason: `A section named ${name} was just created` }); continue; }
      throw err;
    }
    const r = await autoEnroll.syncSection(section.toObject(), by); // eslint-disable-line no-await-in-loop
    opened.push({ number: n, section: { _id: section._id, name }, courses: r.created });
  }
  return { opened, skipped };
}

/** Gives every live course of the program's active sections in the term that has no teacher the best available one. */
async function assignMissingTeachers({ programId, semesterId, actor = null }) {
  const sectionIds = await ClassSection.find({ programId, semesterId, status: 'Active' }).distinct('_id');
  if (!sectionIds.length) return { assigned: [], unassigned: [], checked: 0 };
  const offerings = await CourseOffering.find({
    semesterId, status: t({ $in: ta.LIVE }), teacherId: null, $or: [{ sectionId: t({ $in: sectionIds }) }, { sectionIds: t({ $in: sectionIds }) }],
  }).populate('catalogCourseId', 'code title description category courseType facultyId departmentId creditHours status')
    .populate('sectionId', 'name semesterNumber').lean();
  const primaries = new Set((await CourseAllocation.find({ offeringId: t({ $in: offerings.map((o) => o._id) }), status: 'Active', instructorRole: t({ $ne: 'Assistant' }) })
    .distinct('offeringId')).map(str));
  const open = offerings.filter((o) => o.catalogCourseId && !primaries.has(str(o._id)))
    .sort((a, b) => (a.sectionId?.semesterNumber || 0) - (b.sectionId?.semesterNumber || 0) || str(a.catalogCourseId.code).localeCompare(str(b.catalogCourseId.code)));

  const assigned = [];
  const unassigned = [];
  for (const o of open) {
    const c = o.catalogCourseId;
    const course = { offeringId: o._id, code: c.code, title: c.title, section: o.sectionId?.name || '' };
    // Ranked fresh for each course: the previous assignment changed someone's workload.
    const ranked = await ta.eligibleTeachers(c, { limit: CANDIDATES }); // eslint-disable-line no-await-in-loop
    const pick = ranked.items.filter((r) => r.available);
    if (!pick.length) {
      unassigned.push({ ...course, reason: ranked.total ? 'Every eligible teacher is at their workload limit' : 'No teacher of this course\'s department or faculty' });
      continue;
    }
    let done = null;
    let lastError = '';
    for (const r of pick.slice(0, 3)) {
      try {
        await ta.assignTeacher({ offeringId: o._id, teacherId: r._id, actor }); // eslint-disable-line no-await-in-loop
        done = r;
        break;
      } catch (err) {
        if (!(err instanceof ta.AssignmentError)) throw err;
        lastError = err.message;
      }
    }
    if (done) assigned.push({ ...course, teacher: { _id: done._id, name: done.name }, matched: done.matchedSpecialties || [] });
    else unassigned.push({ ...course, reason: lastError || 'No teacher could be assigned' });
  }
  return { assigned, unassigned, checked: open.length };
}

module.exports = { openSemesters, assignMissingTeachers };
