/**
 * Program timetable sheet: one degree program, one term, every semester (I–VIII) with each section's courses,
 * merger, instructor, room, strength and weekly slot, laid out like the university's printed timetable.
 *
 * Also the merge step of "Auto-generate": the same course (same code, or same title and credit hours) offered in
 * several sections of a term and shift, taught by the SAME teacher, is merged into one class when the students fit
 * one room. Offerings of the same course with different teachers are returned as suggestions; the office picks the
 * teacher and merges them itself (mergeWithTeacher), so no allocation changes without an explicit decision.
 */
const mongoose = require('mongoose');
const CourseOffering = require('../models/CourseOffering');
const CourseEnrollment = require('../models/CourseEnrollment');
const ClassSchedule = require('../models/ClassSchedule');
const ClassSection = require('../models/ClassSection');
const DegreeProgram = require('../models/DegreeProgram');
const Classroom = require('../models/Classroom');
const ProgramCourse = require('../models/ProgramCourse');
const User = require('../models/User');
const mergedClasses = require('./mergedClasses');
const ta = require('./teacherAcademics');
const { SHIFTS, DAY_NAMES } = require('../constants/timetable');

const t = mongoose.trusted;
const LIVE = ['Planned', 'Active'];
const str = (v) => (v == null ? '' : String(v._id || v));
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const normTitle = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Sections of an offering, each once (an offering may list its main section in sectionIds too). */
const sectionsOf = (o) => [o?.sectionId, ...(o?.sectionIds || [])].filter((s) => s && s._id)
  .filter((s, i, all) => all.findIndex((x) => String(x._id) === String(s._id)) === i);

/** "9:00am-12:00pm", as on the printed timetable. */
function shortTime(start, end) {
  const f = (m) => {
    const h = Math.floor(m / 60);
    return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`;
  };
  return `${f(start)}-${f(end)}`;
}

/** Students per section (active students placed in it) and per offering (enrolled), in two queries. */
async function sizes(sectionIds, offeringIds) {
  const [bySection, byOffering] = await Promise.all([
    sectionIds.length ? User.aggregate([
      { $match: { role: 'Student', status: 'Active', sectionId: { $in: sectionIds.map((x) => new mongoose.Types.ObjectId(str(x))) } } },
      { $group: { _id: '$sectionId', n: { $sum: 1 } } },
    ]) : [],
    offeringIds.length ? CourseEnrollment.aggregate([
      { $match: { offeringId: { $in: offeringIds.map((x) => new mongoose.Types.ObjectId(str(x))) }, status: 'Enrolled' } },
      { $group: { _id: '$offeringId', n: { $sum: 1 } } },
    ]) : [],
  ]);
  const sec = new Map(bySection.map((r) => [str(r._id), r.n]));
  const off = new Map(byOffering.map((r) => [str(r._id), r.n]));
  /** Class size of an offering: the larger of its enrollments and its sections' students (as the clash engine does). */
  const sizeOf = (o) => Math.max(off.get(str(o._id)) || 0, sectionsOf(o).reduce((n, s) => n + (sec.get(str(s._id)) || 0), 0));
  return { sec, off, sizeOf };
}

/* ───────── Sheet ───────── */

async function programSheet({ semesterId, programId }) {
  const program = await DegreeProgram.findById(programId).select('code name totalSemesters departmentId').lean();
  if (!program) return null;
  const sections = await ClassSection.find({ programId, semesterId, status: 'Active' }).select('name shift semesterNumber programId maxCapacity').lean();
  const sectionIds = sections.map((s) => s._id);
  const offerings = sectionIds.length ? await CourseOffering.find({
    semesterId, status: t({ $in: LIVE }), $or: [{ sectionId: t({ $in: sectionIds }) }, { sectionIds: t({ $in: sectionIds }) }],
  })
    .select('catalogCourseId teacherId sectionId sectionIds programId mergedClassId status')
    .populate('catalogCourseId', 'code title creditHours departmentId')
    .populate('teacherId', 'name')
    .populate('sectionId', 'name shift semesterNumber programId')
    .populate('sectionIds', 'name shift semesterNumber programId')
    .populate('mergedClassId', 'status mergedClassCode title label hostOfferingId courseOfferingIds sectionIds totalStudents')
    .lean() : [];

  const merges = offerings.map((o) => (o.mergedClassId?.status === 'Active' ? o.mergedClassId : null));
  const hostIds = merges.filter(Boolean).map((m) => str(m.hostOfferingId));
  const partnerSectionIds = [...new Set(merges.filter(Boolean).flatMap((m) => (m.sectionIds || []).map(str)))];
  const [schedules, partnerSections, { sec, sizeOf }] = await Promise.all([
    ClassSchedule.find({ offeringId: t({ $in: [...new Set([...offerings.map((o) => str(o._id)), ...hostIds])] }) }).populate('roomId', 'roomNumber capacity').lean(),
    partnerSectionIds.length ? ClassSection.find({ _id: t({ $in: partnerSectionIds }) }).select('name programId').populate('programId', 'code').lean() : [],
    sizes(sectionIds, offerings.map((o) => o._id)),
  ]);
  const scheduleOf = new Map(schedules.map((s) => [str(s.offeringId), s]));
  const sectionName = new Map(partnerSections.map((s) => [str(s._id), s.name]));

  const rows = [];
  offerings.forEach((o, i) => {
    const merged = merges[i];
    const mine = sectionsOf(o);
    const host = merged ? str(merged.hostOfferingId) : str(o._id);
    const s = scheduleOf.get(host) || null;
    const strength = mine.reduce((n, x) => n + (sec.get(str(x._id)) || 0), 0) || sizeOf(o);
    for (const section of mine.filter((x) => str(x.programId) === str(programId))) {
      rows.push({
        offeringId: o._id,
        sectionId: section._id,
        section: section.name,
        shift: section.shift || 'Regular',
        semesterNumber: section.semesterNumber || 1,
        classTitle: `${program.code}(${ROMAN[section.semesterNumber || 1] || section.semesterNumber})-${(section.shift || 'Regular')[0]}`,
        course: { code: o.catalogCourseId?.code || '', title: o.catalogCourseId?.title || '', creditHours: o.catalogCourseId?.creditHours ?? null, departmentId: o.catalogCourseId?.departmentId },
        teacher: o.teacherId ? { _id: o.teacherId._id, name: o.teacherId.name } : null,
        strength,
        merged: merged ? {
          _id: merged._id,
          code: merged.mergedClassCode,
          host: host === str(o._id),
          hostOfferingId: host,
          total: merged.totalStudents || 0,
          partners: (merged.sectionIds || []).map((id) => sectionName.get(str(id))).filter((n) => n && !mine.some((x) => x.name === n)),
        } : null,
        schedule: s ? {
          _id: s._id, day: s.day, dayName: DAY_NAMES[s.day], startMin: s.startMin, endMin: s.endMin, slotKey: s.slotKey,
          time: shortTime(s.startMin, s.endMin), published: s.published !== false,
          room: s.roomId ? { _id: s.roomId._id, roomNumber: s.roomId.roomNumber, capacity: s.roomId.capacity } : null,
          viaHost: host !== str(o._id),
        } : null,
        status: !s ? 'unscheduled' : s.published === false ? 'draft' : 'published',
      });
    }
  });
  rows.sort((a, b) => a.semesterNumber - b.semesterNumber || a.section.localeCompare(b.section, undefined, { numeric: true })
    || a.course.code.localeCompare(b.course.code, undefined, { numeric: true }));

  const total = Math.max(program.totalSemesters || 8, ...sections.map((s) => s.semesterNumber || 1));
  // A semester without a section this term still shows what it would teach: its curriculum.
  const emptyNos = Array.from({ length: total }, (_, i) => i + 1).filter((n) => !sections.some((s) => (s.semesterNumber || 1) === n));
  const plan = emptyNos.length ? await ProgramCourse.find({ programId, semesterNumber: t({ $in: emptyNos }), status: 'Active' })
    .sort({ semesterNumber: 1, sortOrder: 1 }).populate('catalogCourseId', 'code title creditHours').lean() : [];
  const semesters = Array.from({ length: total }, (_, i) => {
    const n = i + 1;
    const own = sections.filter((s) => (s.semesterNumber || 1) === n).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const shifts = [...new Set(own.map((s) => s.shift || 'Regular'))];
    const days = [...new Set((shifts.length ? shifts : ['Regular']).flatMap((sh) => SHIFTS[sh].days))]
      .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)); // Monday first, Sunday last
    const list = rows.filter((r) => r.semesterNumber === n).map((r, k) => ({ ...r, sr: k + 1 }));
    return {
      number: n,
      roman: ROMAN[n] || String(n),
      sections: own.map((s) => ({ _id: s._id, name: s.name, shift: s.shift || 'Regular', students: sec.get(str(s._id)) || 0, maxCapacity: s.maxCapacity || 50 })),
      days: days.map((d) => ({ day: d, name: DAY_NAMES[d] })),
      rows: list,
      curriculum: own.length ? [] : plan.filter((p) => p.semesterNumber === n && p.catalogCourseId).map((p) => ({
        code: p.catalogCourseId.code, title: p.catalogCourseId.title, creditHours: p.catalogCourseId.creditHours ?? null, type: p.courseType || 'Core',
      })),
    };
  });
  const count = (st) => rows.filter((r) => r.status === st).length;
  return {
    program: { _id: program._id, code: program.code, name: program.name, departmentId: program.departmentId },
    semesters,
    summary: { emptySemesters: emptyNos.length, plannedCourses: plan.length, courses: rows.length, unscheduled: count('unscheduled'), drafts: count('draft'), published: count('published'), noTeacher: rows.filter((r) => !r.teacher).length },
  };
}

/* ───────── Auto-merge ───────── */

/** First-fit decreasing: splits offerings into groups whose students fit `cap` (single leftovers are dropped). */
function pack(list, cap, sizeOf) {
  const bins = [];
  for (const o of [...list].sort((a, b) => sizeOf(b) - sizeOf(a))) {
    const size = sizeOf(o);
    const bin = bins.find((b) => b.size + size <= cap);
    if (bin) { bin.items.push(o); bin.size += size; } else bins.push({ items: [o], size });
  }
  return bins.filter((b) => b.items.length >= 2);
}

/**
 * Merges same-course, same-teacher, same-shift offerings of a term (only those not yet on the timetable and not in a
 * merged class). With `programId`, only groups that include one of that program's offerings are touched.
 * Returns { merged, suggestions, skipped, capacity }.
 */
async function autoMerge({ semesterId, programId = null, actor = null, inScope = () => true }) {
  const scheduled = new Set((await ClassSchedule.find({ semesterId }).select('offeringId').lean()).map((s) => str(s.offeringId)));
  const offerings = (await CourseOffering.find({ semesterId, status: t({ $in: LIVE }), mergedClassId: null })
    .select('catalogCourseId teacherId sectionId sectionIds programId')
    .populate('catalogCourseId', 'code title creditHours departmentId')
    .populate('teacherId', 'name')
    .populate('sectionId', 'name shift programId')
    .populate('sectionIds', 'name shift programId')
    .populate('programId', 'code departmentId')
    .lean())
    .filter((o) => !scheduled.has(str(o._id)) && o.catalogCourseId && inScope(o));
  const rooms = await Classroom.find({ status: 'Active' }).select('capacity').lean();
  const capacity = Math.max(0, ...rooms.map((r) => r.capacity));
  const { sizeOf } = await sizes([...new Set(offerings.flatMap((o) => sectionsOf(o).map((s) => str(s._id))))], offerings.map((o) => o._id));

  const inProgram = (o) => !programId || sectionsOf(o).some((s) => str(s.programId) === str(programId)) || str(o.programId) === str(programId);
  const groups = new Map();
  for (const o of offerings) {
    const shift = sectionsOf(o)[0]?.shift || 'Regular';
    const key = `${shift}|${normTitle(o.catalogCourseId.title)}|${o.catalogCourseId.creditHours ?? ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  }
  const card = (o) => ({
    offeringId: o._id, section: sectionsOf(o).map((s) => s.name).join(', '), program: o.programId?.code || '',
    teacher: o.teacherId ? { _id: o.teacherId._id, name: o.teacherId.name } : null, students: sizeOf(o),
  });
  const merged = [];
  const suggestions = [];
  const skipped = [];
  for (const list of groups.values()) {
    if (list.length < 2 || !list.some(inProgram)) continue;
    const course = { code: list[0].catalogCourseId.code, title: list[0].catalogCourseId.title };
    const used = new Set();
    const byTeacher = new Map();
    for (const o of list.filter((x) => x.teacherId)) {
      const k = str(o.teacherId._id);
      if (!byTeacher.has(k)) byTeacher.set(k, []);
      byTeacher.get(k).push(o);
    }
    for (const own of byTeacher.values()) {
      for (const bin of pack(own, capacity, sizeOf)) {
        if (!bin.items.some(inProgram)) continue;
        try {
          // eslint-disable-next-line no-await-in-loop
          const { mergedClass: mc } = await mergedClasses.createMerge({ offeringIds: bin.items.map((o) => str(o._id)), actor });
          bin.items.forEach((o) => used.add(str(o._id)));
          merged.push({ _id: mc._id, code: mc.mergedClassCode, course, teacher: bin.items[0].teacherId.name, sections: bin.items.map(card), students: mc.totalStudents });
        } catch (err) {
          if (!(err instanceof mergedClasses.MergeError)) throw err;
          skipped.push({ course, sections: bin.items.map((o) => card(o).section), reason: err.message });
        }
      }
    }
    // Same course, different teachers: suggest groups that fit one room; the office chooses the teacher.
    const rest = list.filter((o) => !used.has(str(o._id)) && o.teacherId);
    if (new Set(rest.map((o) => str(o.teacherId._id))).size < 2) continue;
    for (const bin of pack(rest, capacity, sizeOf)) {
      if (!bin.items.some(inProgram) || new Set(bin.items.map((o) => str(o.teacherId._id))).size < 2) continue;
      const teachers = [...new Map(bin.items.map((o) => [str(o.teacherId._id), { _id: o.teacherId._id, name: o.teacherId.name }])).values()];
      suggestions.push({ course, offerings: bin.items.map(card), teachers, students: bin.size });
    }
  }
  return { merged, suggestions, skipped, capacity };
}

/**
 * Accepts a merge suggestion: makes `teacherId` the primary teacher of every listed offering (through the normal
 * allocation rules: eligibility, duplicates, workload) and merges them. The teacher must already teach one of them.
 */
async function mergeWithTeacher({ offeringIds, teacherId, actor }) {
  const offerings = await CourseOffering.find({ _id: t({ $in: offeringIds }) }).select('teacherId mergedClassId').lean();
  if (offerings.length !== new Set(offeringIds.map(String)).size) return { error: [404, 'One or more offerings no longer exist', 'NOT_FOUND'] };
  if (!offerings.some((o) => str(o.teacherId) === String(teacherId))) return { error: [400, 'Choose one of the teachers who already teach these sections', 'TEACHER_NOT_IN_GROUP'] };
  if (offerings.some((o) => o.mergedClassId)) return { error: [409, 'One of these sections is already in a merged class', 'ALREADY_MERGED'] };
  // Check the whole group first, so a refusal does not leave some sections reassigned.
  const preview = await mergedClasses.evaluate(offeringIds, { coTeaching: { approved: true, reason: 'checking' }, actor: null });
  const blocking = preview.problems.filter((p) => !['TEACHER_MISMATCH', 'COTEACH_REASON', 'COTEACH_PERMISSION'].includes(p.code));
  if (blocking.length) return { error: [400, blocking[0].message, blocking[0].code, { problems: blocking }] };
  const changed = [];
  for (const o of offerings.filter((x) => str(x.teacherId) !== String(teacherId))) {
    try {
      // eslint-disable-next-line no-await-in-loop
      await ta.assignTeacher({ offeringId: o._id, teacherId, actor });
      changed.push({ offeringId: o._id, from: str(o.teacherId) });
    } catch (err) {
      if (err instanceof ta.AssignmentError) return { error: [err.status, err.message, err.code, { changed }] };
      throw err;
    }
  }
  const { mergedClass } = await mergedClasses.createMerge({ offeringIds: offeringIds.map(String), actor });
  return { mergedClass, changed };
}

module.exports = { sizes, sectionsOf, programSheet, autoMerge, mergeWithTeacher, shortTime, ROMAN };
