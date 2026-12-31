/**
 * What part of the university an admin account may see and change.
 *
 * - Super Admin and office staff (Sub Admins): the whole university, limited only by their permissions.
 * - Department Coordinator: one department (`departmentId`).
 * - Faculty Dean: every department of one faculty (`facultyId`); `scopeDepartmentIds` is worked out by requireAuth.
 *
 * `null` from scopeDepts means "no limit". A scoped account without a valid department or faculty gets an empty list,
 * so it sees nothing instead of everything.
 *
 * Two layers use this file:
 *  1. scopeGuard (called by requireAuth and requirePermission) refuses a request that NAMES a faculty, department,
 *     program, section, course, offering or student outside the area: 403 OUT_OF_SCOPE.
 *  2. The controllers filter every list and check every record they open with the helpers below.
 */
const mongoose = require('mongoose');
const { isScoped } = require('../constants/permissions');

const t = mongoose.trusted;
const str = (v) => (v == null ? '' : String(v._id || v));
const isId = (v) => typeof v === 'string' && /^[0-9a-f]{24}$/i.test(v);
// Models are loaded when needed: User and Department are themselves loaded by the middleware that uses this file.
const M = (name) => require(`../models/${name}`);

const OUT_OF_SCOPE = { error: 'This record is outside the faculty or department assigned to your account', code: 'OUT_OF_SCOPE' };
const deny = (res) => res.status(403).json(OUT_OF_SCOPE);

/** The departments of an account: null = whole university, otherwise a list of id strings (maybe empty). */
function scopeDepts(user) {
  if (!isScoped(user)) return null;
  if (user.adminType === 'DepartmentCoordinator') return user.departmentId ? [str(user.departmentId)] : [];
  return (user.scopeDepartmentIds || []).map(str);
}

/** Reads the departments of a Dean's faculty (stored with the cached account by requireAuth). */
async function loadScope(user) {
  if (user?.role !== 'Admin' || user.adminType !== 'FacultyDean') return user;
  const ids = user.facultyId ? await M('Department').find({ facultyId: user.facultyId }).distinct('_id') : [];
  return { ...user, scopeDepartmentIds: ids.map(str) };
}

/** True when the account is unlimited or one of the departments is its own. */
function inScope(user, ...departmentIds) {
  const mine = scopeDepts(user);
  return !mine || departmentIds.some((d) => d && mine.includes(str(d)));
}

/** The course's own department, or the department of the program it is taught to. */
const offeringDepts = (o) => [o?.catalogCourseId?.departmentId, o?.programId?.departmentId].filter(Boolean).map(str);
const offeringInScope = (user, o) => inScope(user, ...offeringDepts(o));

/** Mongo filter on a department field ({} when unlimited). */
function deptFilter(user, field = 'departmentId') {
  const mine = scopeDepts(user);
  return mine ? { [field]: t({ $in: mine.map((d) => new mongoose.Types.ObjectId(d)) }) } : {};
}

async function facultyIdsOf(user) {
  const mine = scopeDepts(user);
  if (!mine) return null;
  if (user.adminType === 'FacultyDean') return user.facultyId ? [str(user.facultyId)] : [];
  return (await M('Department').find({ _id: t({ $in: mine }) }).distinct('facultyId')).map(str);
}

async function programIdsOf(user) {
  const mine = scopeDepts(user);
  if (!mine) return null;
  return (await M('DegreeProgram').find({ departmentId: t({ $in: mine }) }).distinct('_id')).map(str);
}

/** Mongo filter for student accounts of the area ({} when unlimited). */
async function studentFilter(user) {
  const mine = scopeDepts(user);
  if (!mine) return {};
  const programs = await programIdsOf(user);
  // A student belongs to the department of their program; the department field covers accounts without a program.
  return { $and: [{ $or: [{ programId: t({ $in: programs }) }, { programId: null, departmentId: t({ $in: mine }) }] }] };
}

/** Teacher accounts of the area (own department or an official faculty/department assignment): null = no limit. */
async function teacherIdsOf(user) {
  const mine = scopeDepts(user);
  if (!mine) return null;
  const [own, assigned] = await Promise.all([
    M('User').find({ role: 'Teacher', departmentId: t({ $in: mine }) }).distinct('_id'),
    M('FacultyMember').find({ 'facultyDepartmentAssignments.departmentIds': t({ $in: mine }), userId: t({ $ne: null }) }).distinct('userId'),
  ]);
  return [...new Set([...own, ...assigned].map(str))];
}

/** Mongo condition for offerings of the area (the course or the program belongs to it): null = no limit. */
async function offeringFilter(user) {
  const mine = scopeDepts(user);
  if (!mine) return null;
  const [programs, courses] = await Promise.all([programIdsOf(user), M('CatalogCourse').find({ departmentId: t({ $in: mine }) }).distinct('_id')]);
  return { $or: [{ programId: t({ $in: programs }) }, { catalogCourseId: t({ $in: courses }) }] };
}

/** Ids of those offerings: null = no limit. */
async function offeringIdsOf(user, filter = {}) {
  const area = await offeringFilter(user);
  return area && (await M('CourseOffering').find({ ...filter, $and: [area] }).distinct('_id')).map(str);
}

/* ───────── One record ───────── */

/** Departments a record belongs to, or null when the record does not exist (the controller then answers 404). */
const LOOKUPS = {
  faculty: async (id, user) => ((await facultyIdsOf(user))?.includes(str(id)) ? scopeDepts(user) : []),
  department: async (id) => ((await M('Department').exists({ _id: id })) ? [id] : null),
  program: async (id) => { const p = await M('DegreeProgram').findById(id).select('departmentId').lean(); return p && [p.departmentId]; },
  course: async (id) => { const c = await M('CatalogCourse').findById(id).select('departmentId').lean(); return c && [c.departmentId]; },
  section: async (id) => { const s = await M('ClassSection').findById(id).select('programId').populate('programId', 'departmentId').lean(); return s && [s.programId?.departmentId]; },
  offering: async (id) => {
    const o = await M('CourseOffering').findById(id).select('catalogCourseId programId').populate('catalogCourseId', 'departmentId').populate('programId', 'departmentId').lean();
    return o && offeringDepts(o);
  },
  allocation: async (id) => { const a = await M('CourseAllocation').findById(id).select('offeringId').lean(); return a && LOOKUPS.offering(a.offeringId); },
  student: async (id) => {
    const s = await M('User').findById(id).select('role departmentId programId').populate('programId', 'departmentId').lean();
    return s && [s.programId?.departmentId || s.departmentId];
  },
  teacher: async (id) => {
    const [u, f] = await Promise.all([
      M('User').findById(id).select('departmentId').lean(),
      M('FacultyMember').findOne({ userId: id }).select('facultyDepartmentAssignments').lean(),
    ]);
    return u && [u.departmentId, ...(f?.facultyDepartmentAssignments || []).flatMap((a) => a.departmentIds || [])];
  },
  user: async (id) => {
    const u = await M('User').findById(id).select('role').lean();
    if (!u) return null;
    if (u.role === 'Student') return LOOKUPS.student(id);
    return u.role === 'Teacher' ? LOOKUPS.teacher(id) : []; // admin accounts are never part of an area
  },
};

/** May this account use the record? Unknown records pass, so the endpoint gives its normal 404. */
async function mayUse(user, kind, id) {
  if (!scopeDepts(user)) return true;
  if (!isId(str(id))) return true;
  const depts = await LOOKUPS[kind](str(id), user);
  return depts === null || inScope(user, ...depts.filter(Boolean));
}

/** Route middleware: the record in the URL must be inside the area. */
const scopeParam = (kind, name = 'id') => async (req, res, next) => {
  try {
    return (await mayUse(req.authUser, kind, req.params[name])) ? next() : deny(res);
  } catch (err) { return next(err); }
};

/* ───────── Guard for every request ───────── */

const FIELDS = { facultyId: 'faculty', departmentId: 'department', programId: 'program', sectionId: 'section', catalogCourseId: 'course', offeringId: 'offering', studentId: 'student' };
// A department's course is often taught to another department's program (service courses), so a Coordinator may choose
// the class for it; the controller checks the course itself. A Dean stays inside the faculty.
const SERVICE_COURSES = /^\/api\/(teacher-assignments|merged-classes)(\/|$)/;

/** False when the request names something outside the account's area. */
async function scopeGuard(user, path, ...sources) {
  if (!scopeDepts(user)) return true;
  const service = user.adminType === 'DepartmentCoordinator' && SERVICE_COURSES.test(path);
  const checks = new Map();
  for (const src of sources) {
    if (!src || typeof src !== 'object') continue;
    for (const [field, kind] of Object.entries(FIELDS)) {
      const v = src[field];
      if (!isId(v)) continue;
      if (service && (field === 'programId' || field === 'sectionId')) continue;
      checks.set(`${kind}|${v}`, [kind, v]);
    }
  }
  const ok = await Promise.all([...checks.values()].map(([kind, v]) => mayUse(user, kind, v)));
  return ok.every(Boolean);
}

module.exports = {
  OUT_OF_SCOPE, deny, isScoped, scopeDepts, loadScope, inScope, offeringDepts, offeringInScope, deptFilter, facultyIdsOf, programIdsOf,
  studentFilter, teacherIdsOf, offeringFilter, offeringIdsOf, mayUse, scopeParam, scopeGuard,
};
