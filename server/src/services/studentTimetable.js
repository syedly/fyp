/**
 * One student's own timetable in the layout of the printed program sheet (services/timetableSheet): only the courses
 * they are enrolled in, one block per current term, with class, instructor, room, strength and one column per day.
 * Only published classes are shown; a course the office has not published yet has the status "unscheduled", so a
 * draft time or room never reaches a student. A merged class shows the shared slot of its host offering.
 */
const mongoose = require('mongoose');
const CourseEnrollment = require('../models/CourseEnrollment');
const CourseOffering = require('../models/CourseOffering');
const ClassSchedule = require('../models/ClassSchedule');
const ClassSection = require('../models/ClassSection');
const User = require('../models/User');
const { sizes, sectionsOf, shortTime, ROMAN } = require('./timetableSheet');
const { SHIFTS, DAY_NAMES } = require('../constants/timetable');

const t = mongoose.trusted;
const str = (v) => (v == null ? '' : String(v._id || v));
const roman = (n) => ROMAN[n] || String(n);

/** semesters: the current terms (lean). Returns { student, terms: [{ term, program, semester, summary }] }; terms without a course are left out. */
async function studentSheets(studentId, semesters) {
  const [me, enrollments] = await Promise.all([
    User.findById(studentId).select('name rollNumber registrationNo programId sectionId currentSemester')
      .populate('programId', 'code name').populate('sectionId', 'name shift semesterNumber semesterId programId').lean(),
    CourseEnrollment.find({ studentId, status: 'Enrolled', semesterId: t({ $in: semesters.map((s) => s._id) }) }).select('offeringId').lean(),
  ]);
  if (!me) return null;
  const student = { name: me.name, rollNumber: me.rollNumber || me.registrationNo || '' };
  const offerings = enrollments.length ? await CourseOffering.find({ _id: t({ $in: enrollments.map((e) => e.offeringId) }), status: t({ $in: ['Planned', 'Active'] }) })
    .select('catalogCourseId teacherId sectionId sectionIds programId semesterId mergedClassId')
    .populate('catalogCourseId', 'code title creditHours')
    .populate('teacherId', 'name')
    .populate('programId', 'code name')
    .populate('sectionId', 'name shift semesterNumber programId')
    .populate('sectionIds', 'name shift semesterNumber programId')
    .populate('mergedClassId', 'status mergedClassCode hostOfferingId sectionIds totalStudents')
    .lean() : [];
  if (!offerings.length) return { student, terms: [] };

  const mergeOf = (o) => (o.mergedClassId?.status === 'Active' ? o.mergedClassId : null);
  const hostOf = (o) => str(mergeOf(o)?.hostOfferingId || o._id);
  const partnerIds = [...new Set(offerings.flatMap((o) => (mergeOf(o)?.sectionIds || []).map(str)))];
  const [schedules, partners, { sec, sizeOf }] = await Promise.all([
    ClassSchedule.find({ offeringId: t({ $in: [...new Set(offerings.map(hostOf))] }), ...ClassSchedule.visible() }).populate('roomId', 'roomNumber building floor').lean(),
    partnerIds.length ? ClassSection.find({ _id: t({ $in: partnerIds }) }).select('name').lean() : [],
    sizes([...new Set(offerings.flatMap((o) => sectionsOf(o).map(str)))], offerings.map((o) => o._id)),
  ]);
  const slotOf = new Map(schedules.map((s) => [str(s.offeringId), s]));
  const nameOf = new Map(partners.map((s) => [str(s._id), s.name]));

  const terms = [];
  for (const term of semesters) {
    const own = offerings.filter((o) => str(o.semesterId) === str(term));
    if (!own.length) continue;
    // The class the student attends this course with: their own section when it takes the course, else the offering's.
    const sectionFor = (o) => { const all = sectionsOf(o); return all.find((s) => str(s) === str(me.sectionId)) || all[0] || null; };
    const rows = own.map((o) => {
      const section = sectionFor(o);
      const merged = mergeOf(o);
      const s = slotOf.get(hostOf(o)) || null;
      const n = section?.semesterNumber || me.currentSemester || 1;
      const code = o.programId?.code || me.programId?.code || '';
      return {
        offeringId: o._id, sectionId: section?._id || null, section: section?.name || '', shift: section?.shift || s?.shift || 'Regular', semesterNumber: n,
        classTitle: `${code}(${roman(n)})-${(section?.shift || 'Regular')[0]}`,
        course: { code: o.catalogCourseId?.code || '', title: o.catalogCourseId?.title || '', creditHours: o.catalogCourseId?.creditHours ?? null },
        teacher: o.teacherId ? { _id: o.teacherId._id, name: o.teacherId.name } : null,
        strength: merged?.totalStudents || sizeOf(o),
        merged: merged ? { code: merged.mergedClassCode, total: merged.totalStudents || 0, partners: (merged.sectionIds || []).filter((id) => str(id) !== str(section)).map((id) => nameOf.get(str(id))).filter(Boolean) } : null,
        schedule: s ? {
          _id: s._id, day: s.day, dayName: DAY_NAMES[s.day], startMin: s.startMin, endMin: s.endMin, time: shortTime(s.startMin, s.endMin), published: true,
          room: s.roomId ? { _id: s.roomId._id, roomNumber: s.roomId.roomNumber, building: s.roomId.building || '', floor: s.roomId.floor ?? null } : null,
        } : null,
        status: s ? 'published' : 'unscheduled',
      };
    });
    // In the order of the week, courses without a class time last.
    const at = (r) => (r.schedule ? ((r.schedule.day + 6) % 7) * 1440 + r.schedule.startMin : Infinity);
    rows.sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)) || a.course.code.localeCompare(b.course.code, undefined, { numeric: true }));
    rows.forEach((r, i) => { r.sr = i + 1; });

    const count = {};
    rows.forEach((r) => { count[r.semesterNumber] = (count[r.semesterNumber] || 0) + 1; });
    const mine = str(me.sectionId?.semesterId) === str(term) ? me.sectionId.semesterNumber : null;
    const number = mine || Number(Object.entries(count).sort((a, b) => b[1] - a[1])[0][0]);
    const sections = [...new Map(own.map(sectionFor).filter(Boolean).map((s) => [str(s), s])).values()]
      .map((s) => ({ _id: s._id, name: s.name, shift: s.shift || 'Regular', students: sec.get(str(s)) || 0 }));
    const days = [...new Set([...(sections.length ? sections : [{ shift: 'Regular' }]).flatMap((s) => SHIFTS[s.shift]?.days || []), ...rows.filter((r) => r.schedule).map((r) => r.schedule.day)])]
      .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
    const scheduled = rows.filter((r) => r.schedule).length;
    const program = me.programId || own.find((o) => o.programId)?.programId || null;
    terms.push({
      term: { _id: term._id, name: term.name, startDate: term.startDate, endDate: term.endDate },
      program: { code: program?.code || '', name: program?.name || 'My courses' },
      semester: { number, roman: roman(number), sections, days: days.map((d) => ({ day: d, name: DAY_NAMES[d] })), rows },
      summary: { courses: rows.length, scheduled, unscheduled: rows.length - scheduled, creditHours: rows.reduce((n, r) => n + (Number(r.course.creditHours) || 0), 0) },
    });
  }
  return { student, terms };
}

module.exports = { studentSheets };
