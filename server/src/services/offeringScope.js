/**
 * Shared helpers for office screens that list course offerings: the populate list, a compact view, and the
 * offerings an admin may see (all, or only their own department for a Department Coordinator).
 */
const mongoose = require('mongoose');
const CourseOffering = require('../models/CourseOffering');
const Department = require('../models/Department');
const { hasPermission, isSuperAdmin } = require('../constants/permissions');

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
const coordinatorDept = (u) => (u?.adminType === 'DepartmentCoordinator' && u.departmentId ? String(u.departmentId) : null);

/** { all, dept } — whether the admin sees every offering (with any of allPerms) or their department's (with deptPerms). */
function officeAccess(user, allPerms, deptPerms) {
  const all = isSuperAdmin(user) || hasPermission(user, ...allPerms);
  const dept = !all && !!coordinatorDept(user) && hasPermission(user, ...deptPerms) ? coordinatorDept(user) : null;
  return { all, dept, any: all || !!dept };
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
  if (!access.all) rows = rows.filter((o) => deptsOf(o).includes(access.dept));
  return rows;
}

const canSeeOffering = (access, offering) => access.all || (!!access.dept && deptsOf(offering).includes(access.dept));

module.exports = { OFFERING_POP, offeringView, deptsOf, coordinatorDept, officeAccess, scopedOfferings, canSeeOffering };
