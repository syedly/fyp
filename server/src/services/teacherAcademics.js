/**
 * Teacher academic profile and smart course assignment.
 *
 * - A teacher (User role Teacher) may have a FacultyMember profile with `facultyDepartmentAssignments`
 *   ([{ facultyId, departmentIds }]) and `specialties`. Teachers without a profile association fall back to their
 *   account's `departmentId`, so accounts made in User Management keep working.
 * - A teacher is eligible for a course when one of their associations holds the course's faculty and department.
 * - Specialties only rank teachers (recommendation); they never block an assignment.
 * - Workload = credit hours of the teacher's active assignments (primary and assistant) in live offerings.
 *   The limit is the profile's own `maxCreditHours` or the university default; going past it needs
 *   `admin.workload.override`, a reason, and is recorded on the assignment.
 * - Merged (cross-listed) classes: with the 'once' policy (default) a merged class counts once (its largest credit
 *   hours); the other offerings of the class are listed with 0 and `merged: true`.
 */
const mongoose = require('mongoose');
const AcademicFaculty = require('../models/AcademicFaculty');
const Department = require('../models/Department');
const FacultyMember = require('../models/FacultyMember');
const CourseAllocation = require('../models/CourseAllocation');
const CourseOffering = require('../models/CourseOffering');
const CatalogCourse = require('../models/CatalogCourse');
const Course = require('../models/Course');
const User = require('../models/User');
const { getSettings } = require('./settings');
const { hasPermission } = require('../constants/permissions');
const autoEnroll = require('./autoEnroll');

const t = mongoose.trusted;
const LIVE = ['Planned', 'Active'];
const DEFAULT_LIMIT = 12;
const isId = (v) => mongoose.isValidObjectId(v) && String(v).length === 24;
const str = (v) => (v == null ? '' : String(v._id || v));

class AssignmentError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/* ───────── Specialties ───────── */

/** Trimmed, single-spaced, at most 60 characters, no duplicates (case-insensitive), at most 40 entries. */
function cleanSpecialties(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const s = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
    if (out.length >= 40) break;
  }
  return out;
}

const DEFAULT_SPECIALTIES = [
  'Programming', 'Python', 'C++', 'Java', 'JavaScript', 'Web Development', 'Database Management', 'Artificial Intelligence',
  'Machine Learning', 'Data Structures', 'Algorithms', 'Operating Systems', 'Software Engineering', 'Networking',
  'Information Security', 'Cloud Computing', 'Mobile Application Development', 'Digital Logic Design', 'Computer Architecture',
  'Mathematics', 'Statistics', 'Physics', 'English', 'Communication Skills', 'Islamic Studies', 'Pakistan Studies',
  'Accounting', 'Finance', 'Economics', 'Management', 'Marketing',
];

/** Shared list (settings) + every specialty already on a teacher profile, sorted. */
async function specialtyCatalog() {
  const [settings, used] = await Promise.all([getSettings(), FacultyMember.distinct('specialties')]);
  return cleanSpecialties([...(settings.specialtyCatalog || DEFAULT_SPECIALTIES), ...used])
    .sort((a, b) => a.localeCompare(b));
}

// Course words → specialties that fit it. Used only to rank teachers.
const TOPICS = [
  [/program|coding|object.?oriented|\boop\b/, ['programming', 'python', 'c++', 'java', 'c#', 'javascript', 'data structures', 'software development']],
  [/data structure|algorithm/, ['data structures', 'algorithms', 'programming', 'c++', 'python', 'java']],
  [/database|\bsql\b|data base/, ['database', 'databases', 'database management', 'database systems', 'sql', 'mongodb']],
  [/\bweb\b|internet|html/, ['web development', 'web engineering', 'javascript', 'html', 'css', 'react', 'node.js', 'php']],
  [/artificial intelligence|\bai\b|machine learning|data mining|data science|neural|deep learning/, ['artificial intelligence', 'machine learning', 'data science', 'deep learning', 'data mining', 'python']],
  [/network|cloud|distributed/, ['networking', 'computer networks', 'cloud computing', 'network security', 'distributed systems']],
  [/security|cyber|crypt/, ['information security', 'cyber security', 'network security', 'cryptography']],
  [/operating system/, ['operating systems', 'linux', 'systems programming']],
  [/software|requirement|design pattern|project management|testing|quality|system analysis/, ['software engineering', 'software testing', 'project management', 'agile']],
  [/calculus|algebra|mathemat|statistic|probability|discrete|numerical|differential/, ['mathematics', 'statistics', 'calculus', 'linear algebra', 'discrete mathematics']],
  [/physics|mechanic/, ['physics', 'applied physics']],
  [/english|communication|writing|composition/, ['english', 'communication skills', 'technical writing']],
  [/digital logic|computer organization|architecture|assembly|embedded|electronic|circuit/, ['digital logic design', 'computer architecture', 'electronics', 'embedded systems']],
  [/mobile|android|\bios\b/, ['mobile application development', 'android', 'flutter', 'kotlin', 'swift']],
  [/graphics|human computer|interaction/, ['computer graphics', 'hci', 'human computer interaction', 'ui/ux']],
  [/automata|compiler|theory of computation/, ['theory of automata', 'compiler construction', 'theory of computation']],
  [/account|financ|economic|business|management|marketing/, ['accounting', 'finance', 'economics', 'business administration', 'management', 'marketing']],
  [/islamic|pakistan studies|ethic/, ['islamic studies', 'pakistan studies', 'ethics']],
];
const STOP = new Set(['introduction', 'fundamentals', 'fundamental', 'and', 'the', 'for', 'with', 'principles', 'applied', 'advanced',
  'basic', 'basics', 'course', 'theory', 'elective', 'project', 'final', 'year', 'skills', 'studies', 'systems', 'design', 'analysis', 'lab']);

function courseTerms(course = {}) {
  const title = `${course.title || ''} ${course.shortName || ''}`.toLowerCase();
  const text = `${title} ${course.category || ''} ${course.description || ''}`.toLowerCase();
  const words = new Set(title.split(/[^a-z0-9+#]+/).filter((w) => w.length >= 3 && !STOP.has(w)));
  const related = new Set();
  for (const [re, list] of TOPICS) if (re.test(text)) list.forEach((x) => related.add(x));
  return { title, words, related };
}

/** Teacher specialties that fit the course (empty = no recommendation, never a restriction). */
function matchSpecialties(course, specialties = [], terms = courseTerms(course)) {
  return (specialties || []).filter((raw) => {
    const s = String(raw).toLowerCase().trim();
    if (!s) return false;
    if (terms.related.has(s)) return true;
    if (s.length >= 4 && terms.title.includes(s)) return true;
    return s.split(/[^a-z0-9+#]+/).some((w) => w.length >= 4 && !STOP.has(w) && terms.words.has(w));
  });
}

/* ───────── Faculty / department associations ───────── */

/**
 * Checks a teacher's associations against the structure. Returns { value, labels } or throws AssignmentError 400.
 * Same faculty twice is merged; each department must belong to its faculty; each faculty needs a department.
 */
async function normalizeAssociations(input) {
  if (input == null) return { value: [], labels: { faculties: [], departments: [] } };
  if (!Array.isArray(input) || input.length > 20) {
    throw new AssignmentError(400, 'VALIDATION_ERROR', 'facultyDepartmentAssignments must be a list (at most 20 faculties)');
  }
  const merged = new Map();
  for (const row of input) {
    const facultyId = str(row?.facultyId);
    if (!isId(facultyId)) throw new AssignmentError(400, 'VALIDATION_ERROR', 'Each faculty association needs a valid faculty');
    const deps = Array.isArray(row?.departmentIds) ? row.departmentIds.map(str) : [];
    if (deps.some((d) => !isId(d))) throw new AssignmentError(400, 'VALIDATION_ERROR', 'Department ids must be valid');
    if (!merged.has(facultyId)) merged.set(facultyId, new Set());
    deps.forEach((d) => merged.get(facultyId).add(d));
  }
  if (!merged.size) return { value: [], labels: { faculties: [], departments: [] } };
  const allDeps = [...merged.values()].flatMap((s) => [...s]);
  const [faculties, departments] = await Promise.all([
    AcademicFaculty.find({ _id: t({ $in: [...merged.keys()] }) }).select('name code status').lean(),
    Department.find({ _id: t({ $in: allDeps }) }).select('name code facultyId status').lean(),
  ]);
  const facById = new Map(faculties.map((f) => [String(f._id), f]));
  const depById = new Map(departments.map((d) => [String(d._id), d]));
  const seenDep = new Set();
  const value = [];
  for (const [facultyId, deps] of merged) {
    const fac = facById.get(facultyId);
    if (!fac) throw new AssignmentError(400, 'INVALID_ASSOCIATION', 'A selected faculty no longer exists');
    if (!deps.size) throw new AssignmentError(400, 'INVALID_ASSOCIATION', `Choose at least one department of ${fac.name}`);
    const keep = [];
    for (const d of deps) {
      const dep = depById.get(d);
      if (!dep) throw new AssignmentError(400, 'INVALID_ASSOCIATION', 'A selected department no longer exists');
      if (String(dep.facultyId) !== facultyId) {
        throw new AssignmentError(400, 'INVALID_ASSOCIATION', `${dep.name} does not belong to ${fac.name}`);
      }
      if (seenDep.has(d)) continue;
      seenDep.add(d);
      keep.push(dep._id);
    }
    value.push({ facultyId: fac._id, departmentIds: keep });
  }
  return {
    value,
    labels: {
      faculties: value.map((v) => facById.get(String(v.facultyId)).name),
      departments: value.flatMap((v) => v.departmentIds.map((d) => depById.get(String(d)).name)),
    },
  };
}

/** [{ facultyId, departmentId }] pairs a teacher may teach in (profile associations, else the account's department). */
function teacherPairs(profile, user, deptFaculty = new Map()) {
  const rows = profile?.facultyDepartmentAssignments || [];
  if (rows.length) {
    return rows.flatMap((r) => (r.departmentIds || []).map((d) => ({ facultyId: str(r.facultyId), departmentId: str(d) })));
  }
  if (user?.departmentId) {
    const departmentId = str(user.departmentId);
    return [{ facultyId: deptFaculty.get(departmentId) || '', departmentId }];
  }
  return [];
}

function fitsCourse(pairs, course) {
  const dep = str(course.departmentId);
  const fac = str(course.facultyId);
  return pairs.some((p) => p.departmentId === dep && (!p.facultyId || !fac || p.facultyId === fac));
}

/* ───────── Workload ───────── */

async function limitFor(profile, settings = null) {
  const s = settings || await getSettings();
  return Number(profile?.maxCreditHours) || Number(s.maxTeachingCreditHours) || DEFAULT_LIMIT;
}

/** Map teacherId → { creditHours, courses, rows } from active assignments in live (Planned / Active) offerings. */
async function workloadFor(teacherIds) {
  const ids = [...new Set((teacherIds || []).map(str))].filter(isId);
  const out = new Map(ids.map((id) => [id, { creditHours: 0, courses: 0, rows: [] }]));
  if (!ids.length) return out;
  const [allocations, settings] = await Promise.all([CourseAllocation.find({ teacherId: t({ $in: ids }), status: 'Active' })
    .populate({
      path: 'offeringId',
      select: 'offeringId status catalogCourseId sectionId semesterId programId mergedClassId',
      populate: [
        { path: 'catalogCourseId', select: 'code title creditHours theoryCreditHours labCreditHours' },
        { path: 'sectionId', select: 'name semesterNumber' },
        { path: 'semesterId', select: 'name' },
        { path: 'programId', select: 'code name' },
      ],
    })
    .lean(), getSettings()]);
  const once = (settings?.mergedWorkloadPolicy || 'once') === 'once';
  // Largest credit hours per (teacher, merged class): that offering counts, the others count 0.
  const counted = new Map();
  if (once) {
    for (const a of allocations) {
      const o = a.offeringId;
      if (!o?.mergedClassId || !LIVE.includes(o.status)) continue;
      const k = `${str(a.teacherId)}|${str(o.mergedClassId)}`;
      const credit = Number(o.catalogCourseId?.creditHours) || 0;
      if (!counted.has(k) || counted.get(k).credit < credit) counted.set(k, { credit, allocationId: str(a._id) });
    }
  }
  for (const a of allocations) {
    const o = a.offeringId;
    if (!o || !LIVE.includes(o.status)) continue;
    const c = o.catalogCourseId || {};
    const key = o.mergedClassId ? `${str(a.teacherId)}|${str(o.mergedClassId)}` : null;
    const shared = once && key && counted.get(key)?.allocationId !== str(a._id);
    const credit = shared ? 0 : Number(c.creditHours) || 0;
    const w = out.get(str(a.teacherId));
    w.creditHours += credit;
    w.courses += shared ? 0 : 1;
    w.rows.push({
      allocationId: a._id, offeringId: o._id, code: c.code || '', title: c.title || '', creditHours: credit,
      theory: c.theoryCreditHours ?? null, practical: c.labCreditHours ?? null,
      section: o.sectionId?.name || '', semesterNumber: o.sectionId?.semesterNumber ?? null,
      program: o.programId?.code || '', term: o.semesterId?.name || '', role: a.instructorRole || 'Primary',
      override: !!a.workloadOverride, merged: !!o.mergedClassId, mergedClassId: o.mergedClassId || null,
    });
  }
  return out;
}

/* ───────── Eligible teachers ───────── */

/**
 * Teachers who may teach `course` (CatalogCourse), ranked: matching specialties first, then those under their
 * limit, then lighter workload. Inactive teachers are never listed.
 */
async function eligibleTeachers(course, { q = '', page = 1, limit = 20 } = {}) {
  const dep = str(course.departmentId);
  const [profiles, deptUsers, settings, departments, faculties] = await Promise.all([
    FacultyMember.find({ 'facultyDepartmentAssignments.departmentIds': dep, userId: t({ $ne: null }) }).lean(),
    User.find({ role: 'Teacher', departmentId: dep }).select('_id').lean(),
    getSettings(),
    Department.find().select('name code facultyId').lean(),
    AcademicFaculty.find().select('name code').lean(),
  ]);
  const depName = new Map(departments.map((d) => [str(d._id), d]));
  const facName = new Map(faculties.map((f) => [str(f._id), f]));
  const deptFaculty = new Map(departments.map((d) => [str(d._id), str(d.facultyId)]));

  const userIds = [...new Set([...profiles.map((p) => str(p.userId)), ...deptUsers.map((u) => str(u._id))])];
  const [users, otherProfiles] = await Promise.all([
    User.find({ _id: t({ $in: userIds }), role: 'Teacher', status: 'Active' }).select('name email departmentId status').lean(),
    FacultyMember.find({ userId: t({ $in: deptUsers.map((u) => u._id) }) }).lean(),
  ]);
  const profileOf = new Map([...otherProfiles, ...profiles].map((p) => [str(p.userId), p]));
  const terms = courseTerms(course);
  const needle = String(q || '').trim().toLowerCase();

  let rows = users.map((u) => {
    const profile = profileOf.get(str(u._id)) || null;
    if (profile && profile.status !== 'Active') return null;
    const pairs = teacherPairs(profile, u, deptFaculty);
    if (!fitsCourse(pairs, course)) return null;
    const specialties = profile?.specialties || [];
    const matched = matchSpecialties(course, specialties, terms);
    const facIds = [...new Set(pairs.map((p) => p.facultyId).filter(Boolean))];
    const quals = profile?.qualifications || [];
    return {
      _id: u._id,
      name: profile?.displayName || u.name,
      email: u.email,
      employeeId: profile?.employeeId || '',
      profileId: profile?._id || null,
      designation: profile?.professional?.designation || '',
      qualification: quals.length ? [quals[0].highest, quals[0].degreeTitle].filter(Boolean).join(' · ') : '',
      experience: profile?.professional?.experience ?? null,
      faculties: facIds.map((f) => facName.get(f)?.name).filter(Boolean),
      departments: pairs.map((p) => depName.get(p.departmentId)?.name).filter(Boolean),
      specialties,
      matchedSpecialties: matched,
      limit: Number(profile?.maxCreditHours) || Number(settings.maxTeachingCreditHours) || DEFAULT_LIMIT,
    };
  }).filter(Boolean);

  if (needle) {
    rows = rows.filter((r) => [r.name, r.email, r.employeeId, r.designation, ...r.specialties]
      .some((x) => String(x || '').toLowerCase().includes(needle)));
  }
  const load = await workloadFor(rows.map((r) => r._id));
  const credit = Number(course.creditHours) || 0;
  rows = rows.map((r) => {
    const w = load.get(str(r._id));
    const after = w.creditHours + credit;
    return {
      ...r,
      assignedCourses: w.courses,
      workload: w.creditHours,
      workloadAfter: after,
      available: after <= r.limit,
      availability: after <= r.limit ? 'Available' : 'Workload limit reached',
    };
  });
  rows.sort((a, b) => (b.matchedSpecialties.length - a.matchedSpecialties.length)
    || (Number(b.available) - Number(a.available))
    || (a.workload - b.workload)
    || a.name.localeCompare(b.name));

  const size = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const pageNo = Math.max(Number(page) || 1, 1);
  return {
    items: rows.slice((pageNo - 1) * size, pageNo * size),
    total: rows.length,
    page: pageNo,
    pages: Math.max(1, Math.ceil(rows.length / size)),
    recommended: rows.filter((r) => r.matchedSpecialties.length).length,
  };
}

/* ───────── LMS course hand-over (shared with academicController) ───────── */

async function ensureLmsCourse(offering, catalog, teacherId) {
  if (!teacherId || !catalog) return null;
  const title = `${catalog.code} ${catalog.title}`.trim();
  let lms = offering.lmsCourseId
    ? await Course.findById(offering.lmsCourseId)
    : await Course.findOne({ teacherId, title });
  if (!lms) {
    lms = await Course.create({ title, description: `Offering ${offering.offeringId} · Assigned by Admin`, teacherId });
    await User.findByIdAndUpdate(teacherId, { $addToSet: { teachingCourses: lms._id } });
  } else if (String(lms.teacherId) !== String(teacherId)) {
    lms.teacherId = teacherId;
    await lms.save();
    await User.findByIdAndUpdate(teacherId, { $addToSet: { teachingCourses: lms._id } });
  }
  return lms._id;
}

/**
 * When an allocation ends, the old teacher must lose the LMS course: it moves to the next primary teacher, or is
 * held by the admin who cancelled it until someone is allocated again (admins cannot use teacher routes).
 */
async function handOverLmsCourse(offering, oldTeacherId, newTeacherId, adminId) {
  if (!offering.lmsCourseId) return;
  const lms = await Course.findById(offering.lmsCourseId);
  if (!lms || String(lms.teacherId) !== String(oldTeacherId)) return;
  lms.teacherId = newTeacherId || adminId;
  await lms.save();
  await User.findByIdAndUpdate(oldTeacherId, { $pull: { teachingCourses: lms._id } });
  if (newTeacherId) await User.findByIdAndUpdate(newTeacherId, { $addToSet: { teachingCourses: lms._id } });
}

async function freshAllocationId() {
  const count = await CourseAllocation.countDocuments();
  for (let i = 1; i <= 5; i += 1) {
    const id = `ALC-${String(count + i).padStart(3, '0')}`;
    // eslint-disable-next-line no-await-in-loop
    if (!(await CourseAllocation.exists({ allocationId: id }))) return id;
  }
  return `ALC-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1e4)}`;
}

/* ───────── Assign / cancel ───────── */

const PRIMARY = { instructorRole: t({ $ne: 'Assistant' }) }; // allocations from before roles existed are primary

/**
 * Checks that a teacher may take a course: an active account (and profile), an association with the course's
 * faculty and department, and room under the workload limit (or an allowed override with a reason).
 * Returns { teacher, credit, load, limit, workloadOverride }; throws AssignmentError otherwise.
 */
async function checkAssignable({ teacherId, catalog, actor, override = false, reason = '' }) {
  const [teacher, profile, settings] = await Promise.all([
    User.findOne({ _id: teacherId, role: 'Teacher' }).select('name email status departmentId').lean(),
    FacultyMember.findOne({ userId: teacherId }).lean(),
    getSettings(),
  ]);
  if (!teacher) throw new AssignmentError(400, 'NOT_FOUND', 'Teacher user not found');
  if (teacher.status !== 'Active' || (profile && profile.status !== 'Active')) {
    throw new AssignmentError(400, 'TEACHER_INACTIVE', `${teacher.name} is not active and cannot receive new assignments`);
  }
  const dept = await Department.findById(catalog.departmentId).select('name facultyId').lean();
  const pairs = teacherPairs(profile, teacher, new Map(dept ? [[str(dept._id), str(dept.facultyId)]] : []));
  if (!fitsCourse(pairs, catalog)) {
    throw new AssignmentError(400, 'NOT_ELIGIBLE', `${teacher.name} has no association with the ${dept?.name || 'course'} department of this course's faculty`);
  }
  const credit = Number(catalog.creditHours) || 0;
  const load = (await workloadFor([teacherId])).get(str(teacherId));
  const limit = await limitFor(profile, settings);
  let workloadOverride;
  if (load.creditHours + credit > limit) {
    const detail = { load: load.creditHours, limit, newLoad: load.creditHours + credit, rows: load.rows };
    if (!override) {
      throw new AssignmentError(409, 'WORKLOAD_LIMIT',
        `${teacher.name} would teach ${load.creditHours + credit} credit hours, above the limit of ${limit}`, detail);
    }
    if (settings.allowWorkloadOverride === false) {
      throw new AssignmentError(403, 'OVERRIDE_DISABLED', 'Workload overrides are turned off in System Settings', detail);
    }
    if (!hasPermission(actor, 'admin.workload.override')) {
      throw new AssignmentError(403, 'MISSING_PERMISSION', 'You do not have permission to override the workload limit', detail);
    }
    const why = String(reason || '').trim();
    if (why.length < 3) throw new AssignmentError(400, 'VALIDATION_ERROR', 'Give a reason for overriding the workload limit', detail);
    workloadOverride = { loadBefore: load.creditHours, limit, newLoad: load.creditHours + credit, reason: why.slice(0, 300), by: actor?._id, at: new Date() };
  }
  return { teacher, credit, load, limit, workloadOverride };
}

/**
 * The offering form sets the primary teacher directly: record it as an active primary allocation (history and
 * workload), replacing the previous primary. Checks must have passed (checkAssignable) before the offering changed.
 */
async function recordPrimary(offering, teacherId, actor, workloadOverride) {
  if (!teacherId) {
    await CourseAllocation.updateMany({ offeringId: offering._id, status: 'Active', ...PRIMARY }, { status: 'Replaced' });
    return null;
  }
  if (await CourseAllocation.exists({ offeringId: offering._id, teacherId, status: 'Active', ...PRIMARY })) return null;
  await CourseAllocation.updateMany({ offeringId: offering._id, status: 'Active', ...PRIMARY }, { status: 'Replaced' });
  // An assistant promoted to primary keeps one active row.
  await CourseAllocation.updateMany({ offeringId: offering._id, teacherId, status: 'Active' }, { status: 'Replaced' });
  const catalog = await CatalogCourse.findById(offering.catalogCourseId).select('creditHours').lean();
  return CourseAllocation.create({
    allocationId: await freshAllocationId(),
    offeringId: offering._id, teacherId,
    sessionId: offering.sessionId, semesterId: offering.semesterId, programId: offering.programId, sectionId: offering.sectionId,
    teachingType: offering.teachingType || 'Theory', scheduleNote: offering.scheduleNote || '',
    instructorRole: 'Primary', creditHours: Number(catalog?.creditHours) || 0, workloadOverride,
    status: 'Active', assignedBy: actor?._id || null,
  });
}

/**
 * Assigns a teacher to an offering. Checks: active teacher, faculty/department association, no duplicate,
 * workload limit (override needs the permission, the setting and a reason). A primary replaces the previous
 * primary and takes the LMS course; an assistant is added beside it.
 */
async function assignTeacher({
  offeringId, teacherId, role = 'Primary', override = false, reason = '', actor, teachingType, scheduleNote,
}) {
  let instructorRole = role === 'Assistant' ? 'Assistant' : 'Primary';
  const offering = await CourseOffering.findById(offeringId);
  if (!offering) throw new AssignmentError(404, 'NOT_FOUND', 'Offering not found');
  // The first teacher of a course is its teacher: an assistant needs a primary teacher to assist.
  const promoted = instructorRole === 'Assistant' && !offering.teacherId && !(await CourseAllocation.exists({ offeringId: offering._id, status: 'Active', ...PRIMARY }));
  if (promoted) instructorRole = 'Primary';
  if (!LIVE.includes(offering.status)) {
    throw new AssignmentError(400, 'OFFERING_CLOSED', `This offering is ${offering.status}; teachers can only be assigned to planned or active offerings`);
  }
  const catalog = await CatalogCourse.findById(offering.catalogCourseId);
  if (!catalog) throw new AssignmentError(404, 'NOT_FOUND', 'Course not found');
  if (instructorRole === 'Primary' && offering.mergedClassId && String(offering.teacherId || '') !== String(teacherId)) {
    const mc = await require('./mergedClasses').activeMergeOf(offering);
    if (mc) {
      throw new AssignmentError(409, 'MERGED_CLASS', `This offering is taught in merged class ${mc.mergedClassCode}; all its sections share one teacher. Unmerge it first to change the primary teacher.`, { mergedClassId: mc._id });
    }
  }
  if (await CourseAllocation.exists({ offeringId: offering._id, teacherId, status: 'Active' })) {
    const name = (await User.findById(teacherId).select('name').lean())?.name || 'This teacher';
    throw new AssignmentError(409, 'DUPLICATE_ASSIGNMENT', `${name} is already assigned to this course and section`);
  }
  const { teacher, credit, load, limit, workloadOverride } = await checkAssignable({ teacherId, catalog, actor, override, reason });

  if (instructorRole === 'Primary') {
    await CourseAllocation.updateMany({ offeringId: offering._id, status: 'Active', ...PRIMARY }, { status: 'Replaced' });
  }
  const allocation = await CourseAllocation.create({
    allocationId: await freshAllocationId(),
    offeringId: offering._id,
    teacherId,
    sessionId: offering.sessionId,
    semesterId: offering.semesterId,
    programId: offering.programId,
    sectionId: offering.sectionId,
    teachingType: teachingType || offering.teachingType || 'Theory',
    scheduleNote: String(scheduleNote ?? offering.scheduleNote ?? '').trim().slice(0, 300),
    instructorRole,
    creditHours: credit,
    workloadOverride,
    status: 'Active',
    assignedBy: actor?._id || null,
  });

  if (instructorRole === 'Primary') {
    const previousTeacher = offering.teacherId;
    try {
      offering.teacherId = teacherId;
      offering.teachingType = allocation.teachingType;
      offering.scheduleNote = allocation.scheduleNote;
      offering.lmsCourseId = await ensureLmsCourse(offering, catalog, teacherId);
      if (offering.status === 'Planned') offering.status = 'Active';
      await offering.save();
    } catch (err) {
      // The offering and its allocation must never disagree: undo the allocation (and bring the previous primary back).
      await CourseAllocation.deleteOne({ _id: allocation._id });
      await CourseAllocation.updateMany({ offeringId: offering._id, status: 'Replaced', ...PRIMARY, teacherId: previousTeacher || null }, { status: 'Active' });
      throw err;
    }
    if (previousTeacher && String(previousTeacher) !== String(teacherId) && offering.lmsCourseId) {
      await User.findByIdAndUpdate(previousTeacher, { $pull: { teachingCourses: offering.lmsCourseId } });
    }
    // Students of the section (enrolled before a teacher existed) join the teacher's LMS course too.
    await autoEnroll.syncOffering(offering.toObject(), actor?._id || null);
  }
  return { allocation, offering, catalog, teacher, promoted, workload: { before: load.creditHours, after: load.creditHours + credit, limit } };
}

/** Cancels an assignment. If it was the offering's primary teacher, the latest other primary takes over. */
async function cancelAssignment(allocationId, actorId) {
  const item = await CourseAllocation.findById(allocationId);
  if (!item) throw new AssignmentError(404, 'NOT_FOUND', 'Allocation not found');
  item.status = 'Cancelled';
  await item.save();
  const offering = await CourseOffering.findById(item.offeringId);
  if (offering && String(offering.teacherId) === String(item.teacherId) && item.instructorRole !== 'Assistant') {
    const other = await CourseAllocation.findOne({
      offeringId: offering._id, status: 'Active', _id: t({ $ne: item._id }), ...PRIMARY,
    }).sort({ createdAt: -1 });
    offering.teacherId = other?.teacherId || null;
    await offering.save();
    await handOverLmsCourse(offering, item.teacherId, other?.teacherId || null, actorId);
  }
  return item;
}

/**
 * Repair: every active primary allocation must be the teacher on its offering (that is what students, the timetable and
 * the teacher's dashboard read). Fixes offerings left without their teacher, e.g. by an interrupted save. Idempotent.
 */
async function reconcileAssignments() {
  // A course with only assistants has no teacher: the first assistant becomes its primary teacher.
  const assistants = await CourseAllocation.find({ status: 'Active', instructorRole: 'Assistant' }).sort({ createdAt: 1 }).lean();
  for (const a of assistants) {
    const offering = await CourseOffering.findById(a.offeringId).select('teacherId status').lean();
    if (!offering || !LIVE.includes(offering.status) || offering.teacherId) continue;
    if (await CourseAllocation.exists({ offeringId: a.offeringId, status: 'Active', ...PRIMARY })) continue;
    await CourseAllocation.updateOne({ _id: a._id }, { instructorRole: 'Primary' });
  }
  const allocations = await CourseAllocation.find({ status: 'Active', ...PRIMARY }).sort({ createdAt: 1 }).lean();
  const latest = new Map(allocations.map((a) => [String(a.offeringId), a]));
  let fixed = 0;
  for (const a of latest.values()) {
    const offering = await CourseOffering.findById(a.offeringId);
    if (!offering || !LIVE.includes(offering.status) || String(offering.teacherId || '') === String(a.teacherId)) continue;
    const catalog = await CatalogCourse.findById(offering.catalogCourseId);
    offering.teacherId = a.teacherId;
    offering.lmsCourseId = await ensureLmsCourse(offering, catalog, a.teacherId);
    if (offering.status === 'Planned') offering.status = 'Active';
    await offering.save();
    await autoEnroll.syncOffering(offering.toObject(), null);
    fixed += 1;
  }
  return fixed;
}

module.exports = {
  AssignmentError, cleanSpecialties, specialtyCatalog, DEFAULT_SPECIALTIES, courseTerms, matchSpecialties,
  normalizeAssociations, teacherPairs, fitsCourse, limitFor, workloadFor, eligibleTeachers,
  ensureLmsCourse, handOverLmsCourse, checkAssignable, recordPrimary, assignTeacher, cancelAssignment, reconcileAssignments, LIVE,
};
