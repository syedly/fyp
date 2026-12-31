/**
 * Shared helpers for office screens that list course offerings: the populate list, a compact view, and the
 * offerings an admin may see (all, or only those of their own departments for a Coordinator or Dean).
 */
const mongoose = require('mongoose');
const CourseOffering = require('../models/CourseOffering');
const Department = require('../models/Department');
const DegreeProgram = require('../models/DegreeProgram');
const CatalogCourse = require('../models/CatalogCourse');
const ClassSection = require('../models/ClassSection');
const User = require('../models/User');
const { hasPermission, isSuperAdmin } = require('../constants/permissions');
const { scopeDepts } = require('./adminScope');

const t = mongoose.trusted;

const OFFERING_POP = [
  { path: 'catalogCourseId', select: 'code title creditHours departmentId' },
  { path: 'programId', select: 'code name departmentId' },
  { path: 'sectionId', select: 'name' },
  { path: 'teacherId', select: 'name email' },
  { path: 'semesterId', select: 'name' },
];
const offeringView = (o) => ({
  _id: o._id, offeringId: o.offeringId, code: o.catalogCourseId?.code || '', title: o.catalogCourseId?.title || '',
  section: o.sectionId?.name || '', program: o.programId?.code || '', semester: o.semesterId?.name || '', status: o.status,
  teacher: o.teacherId ? { _id: o.teacherId._id, name: o.teacherId.name } : null,
});
const deptsOf = (o) => [o.catalogCourseId?.departmentId, o.programId?.departmentId].filter(Boolean).map(String);

/**
 * { all, depts, any } — whether the admin sees every offering (with any of allPerms), or those of `depts`: a Coordinator
 * or Dean with one of allPerms or deptPerms never sees more than their own departments.
 */
function officeAccess(user, allPerms, deptPerms) {
  const mine = scopeDepts(user);
  if (!mine) { const all = isSuperAdmin(user) || hasPermission(user, ...allPerms); return { all, depts: [], any: all }; }
  const depts = hasPermission(user, ...allPerms, ...deptPerms) ? mine : [];
  return { all: false, depts, any: depts.length > 0 };
}

/** Offerings in the given statuses filtered by programId / departmentId / facultyId / semesterId, within the access. */
async function scopedOfferings(access, q = {}, statuses = ['Planned', 'Active']) {
  const f = { status: t({ $in: statuses }) };
  if (q.programId) f.programId = q.programId;
  if (q.semesterId) f.semesterId = q.semesterId;
  let rows = await CourseOffering.find(f).populate(OFFERING_POP).lean();
  let depts = null;
  if (q.departmentId) depts = [String(q.departmentId)];
  else if (q.facultyId) depts = (await Department.find({ facultyId: q.facultyId }).distinct('_id')).map(String);
  if (depts) rows = rows.filter((o) => deptsOf(o).some((d) => depts.includes(d)));
  if (!access.all) rows = rows.filter((o) => deptsOf(o).some((d) => access.depts.includes(d)));
  return rows;
}

const canSeeOffering = (access, offering) => access.all || deptsOf(offering).some((d) => access.depts.includes(d));

/**
 * Mongo conditions for a list of offerings ($and): faculty, department, program, program semester, section, teacher,
 * course and search text (offering id, course code or title, teacher). An offering without a program counts for the
 * department of its course.
 */
async function offeringConditions({ facultyId, departmentId, programId, semesterNumber, sectionId, teacherId, courseId, search }) {
  const and = [];
  const idsOf = (Model, filter) => Model.find(filter).distinct('_id');
  const inList = (ids) => t({ $in: ids });
  if (facultyId || departmentId) {
    const deps = await idsOf(Department, { ...(facultyId ? { facultyId } : {}), ...(departmentId ? { _id: departmentId } : {}) });
    const [programs, courses] = await Promise.all([
      idsOf(DegreeProgram, { departmentId: inList(deps) }), idsOf(CatalogCourse, { departmentId: inList(deps) }),
    ]);
    and.push({ $or: [{ programId: inList(programs) }, { programId: null, catalogCourseId: inList(courses) }] });
  }
  if (programId) and.push({ programId });
  if (teacherId) and.push({ teacherId });
  if (courseId) and.push({ catalogCourseId: courseId });
  if (sectionId) and.push({ $or: [{ sectionId }, { sectionIds: sectionId }] });
  if (semesterNumber) and.push({ sectionId: inList(await idsOf(ClassSection, { semesterNumber: Number(semesterNumber) || 0 })) });
  if (typeof search === 'string' && search.trim()) {
    const r = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const [courses, teachers] = await Promise.all([
      idsOf(CatalogCourse, { $or: t([{ code: r }, { title: r }]) }), idsOf(User, { role: 'Teacher', name: r }),
    ]);
    and.push({ $or: [{ offeringId: r }, { catalogCourseId: inList(courses) }, { teacherId: inList(teachers) }] });
  }
  return and;
}

module.exports = { offeringConditions, OFFERING_POP, offeringView, deptsOf, officeAccess, scopedOfferings, canSeeOffering };
