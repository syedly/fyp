/**
 * Admin AI teacher allocation: which live course offerings still have no primary teacher, and the best teachers for
 * each, ranked by the same rules as the Assign Teachers screen (services/teacherAcademics.eligibleTeachers:
 * department / faculty fit, matching specialties, workload limit, lighter load first). Assigning goes through
 * teacherAcademics.assignTeacher, so eligibility, duplicates and the workload limit are enforced exactly as on screen.
 */
const mongoose = require('mongoose');
const CourseOffering = require('../models/CourseOffering');
const CourseAllocation = require('../models/CourseAllocation');
const CatalogCourse = require('../models/CatalogCourse');
const ta = require('./teacherAcademics');

const t = mongoose.trusted;
const str = (v) => (v == null ? '' : String(v));
const COURSE_FIELDS = 'code title description category courseType facultyId departmentId creditHours theoryCreditHours labCreditHours status';

const matches = (needle, ...values) => {
  const words = String(needle || '').toLowerCase().split(/\s+/).filter(Boolean);
  const hay = values.filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
};

/**
 * Offerings without a primary teacher. q filters by course code / title, program, section, department or term
 * (every word must match). deptIds limits a Coordinator or Dean to the courses of their departments.
 */
async function allocationGaps({ q = '', deptIds = null, limit = 10, candidates = 3 } = {}) {
  const offerings = await CourseOffering.find({ status: t({ $in: ta.LIVE }) })
    .select('offeringId catalogCourseId semesterId programId sectionId sectionIds teacherId status')
    .populate({ path: 'catalogCourseId', select: COURSE_FIELDS, populate: { path: 'departmentId', select: 'name code' } })
    .populate('semesterId', 'name').populate('programId', 'code name').populate('sectionId', 'name semesterNumber')
    .lean();
  const ids = offerings.map((o) => o._id);
  const primaries = new Set((await CourseAllocation.find({ offeringId: t({ $in: ids }), status: 'Active', instructorRole: t({ $ne: 'Assistant' }) }).distinct('offeringId')).map(str));

  let open = offerings.filter((o) => o.catalogCourseId && !o.teacherId && !primaries.has(str(o._id)));
  if (deptIds) open = open.filter((o) => deptIds.includes(str(o.catalogCourseId.departmentId?._id)));
  if (q) {
    open = open.filter((o) => matches(q, o.catalogCourseId.code, o.catalogCourseId.title, o.programId?.code, o.programId?.name,
      o.sectionId?.name, o.catalogCourseId.departmentId?.name, o.catalogCourseId.departmentId?.code, o.semesterId?.name, o.offeringId));
  }
  open.sort((a, b) => str(a.programId?.code).localeCompare(str(b.programId?.code))
    || (a.sectionId?.semesterNumber || 0) - (b.sectionId?.semesterNumber || 0)
    || str(a.catalogCourseId.code).localeCompare(str(b.catalogCourseId.code)));

  const size = Math.min(Math.max(Number(limit) || 10, 1), 25);
  const shown = open.slice(0, size);
  // Each course is ranked on its own, so they are looked up together instead of one after the other.
  const items = await Promise.all(shown.map(async (o) => {
    const c = o.catalogCourseId;
    const ranked = await ta.eligibleTeachers({ ...c, departmentId: c.departmentId?._id || c.departmentId }, { limit: candidates });
    return {
      offeringId: o._id,
      offeringCode: o.offeringId,
      course: { code: c.code, title: c.title, creditHours: c.creditHours || 0, department: c.departmentId?.name || null },
      program: o.programId?.code || null,
      section: o.sectionId?.name || null,
      semesterNumber: o.sectionId?.semesterNumber ?? null,
      term: o.semesterId?.name || null,
      status: o.status,
      eligibleTeachers: ranked.total,
      candidates: ranked.items.map((r) => ({
        teacherId: r._id, name: r.name, designation: r.designation || null, matchedSpecialties: r.matchedSpecialties,
        workload: r.workload, workloadAfter: r.workloadAfter, limit: r.limit, available: r.available,
      })),
    };
  }));
  return { totalUnassigned: open.length, shown: items.length, items };
}

/** The offering's course with its department, for scope checks before assigning. */
async function offeringCourse(offeringId) {
  const o = await CourseOffering.findById(offeringId).select('catalogCourseId sectionId offeringId').populate('sectionId', 'name').lean();
  if (!o) return null;
  const course = await CatalogCourse.findById(o.catalogCourseId).select('code title departmentId creditHours').lean();
  return { offering: o, course };
}

module.exports = { allocationGaps, offeringCourse };
