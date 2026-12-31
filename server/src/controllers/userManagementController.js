const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('../models/User');
const Department = require('../models/Department');
const {
  PERMISSIONS, ROLE_PRESETS, PERMISSION_GROUPS, MODULE_GROUPS, OFFICE_PRESETS, SUB_ADMIN_OFFICES,
  ADMIN_ASSIGNABLE, PERMISSION_MATRIX, AREA_LABELS, LEVELS,
  assignableFor, sanitizePermissions, isSuperAdmin, hasPermission,
} = require('../constants/permissions');
const AcademicFaculty = require('../models/AcademicFaculty');
const scope = require('../services/adminScope');
const { photoFromDataUrl, setPhoto } = require('../services/profilePhotos');
const { listPage } = require('../services/listPage');
const { passwordProblem, currentPolicy, generateTempPassword } = require('../services/passwords');
const { disconnectUser } = require('../sockets');
const { logRecord, recordChanges, snapshotOf } = require('../services/studentRecords');
const ClassSection = require('../models/ClassSection');
const DegreeProgram = require('../models/DegreeProgram');
const autoEnroll = require('../services/autoEnroll');
const { officialEmailFor, splitName } = require('../services/officialEmail');

const ADMIN_TYPES = ['SuperAdmin', 'SubAdmin', 'DepartmentCoordinator', 'FacultyDean'];

function escapeRegex(s = '') {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function publicUser(u) {
  if (!u) return null;
  const o = u.toObject ? u.toObject() : { ...u };
  delete o.passwordHash;
  delete o.refreshTokenHash;
  return o;
}

function permissionCatalog(req, res) {
  res.json({
    permissions: PERMISSIONS,
    presets: ROLE_PRESETS,
    groups: PERMISSION_GROUPS,
    moduleGroups: MODULE_GROUPS,
    offices: SUB_ADMIN_OFFICES,
    officePresets: OFFICE_PRESETS,
    adminAssignable: ADMIN_ASSIGNABLE,
    // Which boxes each account type may have, and the View / Create / Edit / Delete / Manage table.
    assignable: Object.fromEntries(['SubAdmin', 'DepartmentCoordinator', 'FacultyDean'].map((k) => [k, assignableFor(k)])),
    matrix: PERMISSION_MATRIX,
    levels: LEVELS,
    areas: AREA_LABELS,
  });
}

/** Which account roles the acting admin may see in the user list. */
function visibleRoles(actor) {
  if (isSuperAdmin(actor) || hasPermission(actor, 'admin.users.view')) return ['Admin', 'Teacher', 'Student'];
  const roles = [];
  if (hasPermission(actor, 'admin.teachers.view')) roles.push('Teacher');
  if (hasPermission(actor, 'admin.students.view')) roles.push('Student');
  return roles;
}

/**
 * Only the Super Admin may touch admin accounts; other admins manage Teachers and Students.
 * Returns an error message, or null when allowed.
 */
function guardTarget(actor, target) {
  if (isSuperAdmin(actor)) return null;
  if (target.role === 'Admin') return 'Only the Super Admin can manage admin accounts';
  return null;
}

/**
 * Student placement: the chosen section (it must belong to the program) or, when none is chosen, a section of the
 * program semester (the emptiest one; the first is opened when there is none). Returns { error } or { section, created }.
 */
async function resolveStudentSection({ programId, sectionId, semester, studentId = null }) {
  if (!programId) return sectionId ? { error: 'Choose the program before the section' } : { section: null };
  if (sectionId) {
    const section = await ClassSection.findById(sectionId).lean();
    if (!section) return { error: 'Section not found' };
    if (String(section.programId) !== String(programId)) return { error: 'That section belongs to another program' };
    if (section.status !== 'Active') return { error: `Section ${section.name} is not active` };
    return { section, created: false };
  }
  return autoEnroll.placeStudent(programId, semester, { ignoreStudentId: studentId });
}

/** Enrolls a student in every course of their section (offering the curriculum to the section first). */
async function enrollFromSection(student, section, by) {
  if (!section) return null;
  const offered = await autoEnroll.offerSectionCurriculum(section);
  const synced = await autoEnroll.syncStudent(student._id, by);
  return { section: { _id: section._id, name: section.name }, curriculumCourses: offered.total, courses: synced.courses, added: synced.added, dropped: synced.dropped };
}

const duplicateMessage = (err) => (err.keyPattern?.username ? 'That username is already taken' : 'Email already registered');

/** Validates and normalises admin-type fields. Returns { error } or { fields }. */
async function adminFields(body, existing = {}) {
  const adminType = body.adminType ?? existing.adminType ?? 'SubAdmin';
  if (!ADMIN_TYPES.includes(adminType)) return { error: `adminType must be one of: ${ADMIN_TYPES.join(', ')}` };
  const fields = { adminType, subAdminOffice: undefined, facultyId: undefined, departmentId: null };

  if (adminType === 'SubAdmin') {
    const office = body.subAdminOffice ?? existing.subAdminOffice;
    if (!SUB_ADMIN_OFFICES.includes(office)) return { error: `A Sub Admin needs an office: ${SUB_ADMIN_OFFICES.join(', ')}` };
    fields.subAdminOffice = office;
  }
  if (adminType === 'DepartmentCoordinator') {
    const departmentId = body.departmentId !== undefined ? body.departmentId : existing.departmentId;
    if (!departmentId || !(await Department.exists({ _id: departmentId }))) {
      return { error: 'A Department Coordinator needs a valid department' };
    }
    fields.departmentId = departmentId;
  }
  if (adminType === 'FacultyDean') {
    const facultyId = body.facultyId !== undefined ? body.facultyId : existing.facultyId;
    if (!facultyId || !(await AcademicFaculty.exists({ _id: facultyId }))) return { error: 'A Faculty Dean needs a valid faculty' };
    fields.facultyId = facultyId;
  }
  // Office details of the account.
  for (const k of ['username', 'employeeId', 'designation']) {
    if (body[k] !== undefined) fields[k] = String(body[k] || '').trim() || undefined;
  }
  if (body.phone !== undefined) fields['contact.phone'] = String(body.phone || '').trim() || undefined;
  if (fields.username && await User.exists({ username: fields.username.toLowerCase(), _id: mongoose.trusted({ $ne: existing._id || null }) })) {
    return { error: 'That username is already taken' };
  }

  if (adminType === 'SuperAdmin') {
    fields.permissions = [];
  } else if (Array.isArray(body.permissions)) {
    fields.permissions = sanitizePermissions(body.permissions, assignableFor(adminType));
  } else if (!existing._id || body.adminType || body.subAdminOffice) {
    // New account, or type/office changed without explicit checkboxes: start from the preset.
    fields.permissions = adminType === 'SubAdmin' ? OFFICE_PRESETS[fields.subAdminOffice] : ROLE_PRESETS[adminType];
  }
  return { fields };
}

/** Ends every session of a user: refresh token cleared (no new access tokens) and live sockets dropped. */
function endSessions(req, user) {
  user.refreshTokenHash = null;
  disconnectUser(req.app.get('io'), user._id);
}

async function listUsers(req, res, next) {
  try {
    const actor = req.adminUser;
    const allowed = visibleRoles(actor);
    const q = {};
    if (req.query.role) {
      if (!allowed.includes(req.query.role)) return res.json({ items: [] });
      q.role = req.query.role;
    } else {
      q.role = mongoose.trusted({ $in: allowed });
    }
    if (req.query.status) q.status = req.query.status;
    if (req.query.adminType) q.adminType = req.query.adminType;
    if (req.query.subAdminOffice) q.subAdminOffice = req.query.subAdminOffice;
    if (req.query.search) {
      const r = new RegExp(escapeRegex(req.query.search), 'i');
      q.$or = mongoose.trusted([{ name: r }, { email: r }, { rollNumber: r }, { username: r }, { employeeId: r }]);
    }
    if (req.query.departmentId) q.departmentId = req.query.departmentId;
    if (scope.isScoped(actor)) {
      const [students, teacherIds] = await Promise.all([scope.studentFilter(actor), scope.teacherIdsOf(actor)]);
      q.$and = [{ $or: [{ role: 'Student', ...students }, { role: 'Teacher', _id: mongoose.trusted({ $in: teacherIds }) }] }];
    }
    const query = User.find(q)
      .select('-passwordHash -refreshTokenHash')
      .populate('departmentId', 'name code')
      .populate('facultyId', 'name code')
      .populate('programId', 'name code')
      .populate('sectionId', 'name semesterNumber')
      .sort({ createdAt: -1, _id: -1 })
      .lean();
    res.json(await listPage(query, req.query));
  } catch (err) { next(err); }
}

/** Preview of the official email a new teacher or student would get (the address is fixed when the account is saved). */
async function suggestEmail(req, res, next) {
  try {
    const { role, firstName, middleName, lastName } = req.query;
    const email = await officialEmailFor(role, { firstName, middleName, lastName });
    res.json({ email });
  } catch (err) { next(err); }
}

async function createUser(req, res, next) {
  try {
    const actor = req.adminUser;
    const body = req.body;
    const role = body.role;
    if (role === 'Admin' && !isSuperAdmin(actor)) {
      return res.status(403).json({ error: 'Only the Super Admin can create admin accounts', code: 'SUPER_ADMIN_ONLY' });
    }

    // Name: first / middle / last (or one full name). Teachers and students get their official email from it.
    const names = body.firstName?.trim()
      ? { firstName: body.firstName.trim(), middleName: (body.middleName || '').trim(), lastName: (body.lastName || '').trim() }
      : splitName(body.name);
    const fullName = [names.firstName, names.middleName, names.lastName].filter(Boolean).join(' ') || String(body.name || '').trim();
    if (!fullName) return res.status(400).json({ error: 'First name is required', code: 'VALIDATION_ERROR' });
    let email;
    if (role === 'Admin') {
      email = String(body.email || '').trim().toLowerCase();
      if (!email) return res.status(400).json({ error: 'Email is required for admin accounts', code: 'VALIDATION_ERROR' });
      if (await User.exists({ email })) return res.status(409).json({ error: 'Email already registered' });
    } else {
      email = await officialEmailFor(role, names);
    }

    let temporaryPassword = null;
    let password = body.password;
    if (!password) {
      temporaryPassword = generateTempPassword();
      password = temporaryPassword;
    }
    const problem = passwordProblem(password, await currentPolicy());
    if (problem) return res.status(400).json({ error: problem, code: 'WEAK_PASSWORD' });

    const doc = {
      name: fullName,
      email,
      personalEmail: role === 'Admin' ? '' : String(body.personalEmail || '').trim().toLowerCase(),
      passwordHash: await bcrypt.hash(String(password), 12),
      role,
      roles: [role],
      departmentId: body.departmentId || null,
      programId: role === 'Student' ? body.programId || null : null,
      ...(role === 'Student' ? { sectionId: body.sectionId || null, currentSemester: Number(body.currentSemester) || 1, admissionSessionId: body.admissionSessionId || null } : {}),
      status: body.status || 'Active',
      mustChangePassword: body.mustChangePassword !== false,
    };
    if (role === 'Admin') {
      const r = await adminFields(body);
      if (r.error) return res.status(400).json({ error: r.error, code: 'VALIDATION_ERROR' });
      Object.assign(doc, r.fields);
    } else {
      doc.permissions = ROLE_PRESETS[role];
    }

    // Students: program + semester decide the section, and the section decides every course (no manual enrollment).
    let placement = null;
    if (role === 'Student') {
      if (!doc.programId) return res.status(400).json({ error: 'Choose the degree program: the roll number is made from it', code: 'VALIDATION_ERROR' });
      placement = await resolveStudentSection({ programId: doc.programId, sectionId: doc.sectionId, semester: doc.currentSemester });
      if (placement.error) return res.status(400).json({ error: placement.error, code: 'VALIDATION_ERROR' });
      if (placement.section) {
        doc.sectionId = placement.section._id;
        doc.currentSemester = placement.section.semesterNumber || doc.currentSemester;
        if (!doc.departmentId) doc.departmentId = (await DegreeProgram.findById(doc.programId).select('departmentId').lean())?.departmentId || null;
      }
    }

    const picture = role === 'Admin' ? photoFromDataUrl(body.photo) : null; // a broken picture is refused before anything is saved
    const user = await User.create(doc);
    if (picture) await setPhoto(user._id, picture);
    let enrollment = null;
    if (role === 'Student') {
      enrollment = await enrollFromSection(user, placement?.section, req.user.sub);
      if (enrollment) enrollment.sectionCreated = !!placement.created;
      await logRecord(user._id, 'Admitted', { to: snapshotOf(user), source: 'Account created by the office', by: req.user.sub, remarks: enrollment ? `Section ${enrollment.section.name}; enrolled in ${enrollment.courses} course(s)` : undefined });
    }
    res.status(201).json({ user: publicUser(user), temporaryPassword, enrollment });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: duplicateMessage(err) });
    if (err.status === 400) return res.status(400).json({ error: err.message, code: err.code });
    next(err);
  }
}

async function updateUser(req, res, next) {
  try {
    const actor = req.adminUser;
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    const denied = guardTarget(actor, user);
    if (denied) return res.status(403).json({ error: denied, code: 'SUPER_ADMIN_ONLY' });

    const body = req.body;
    const isSelf = String(user._id) === String(req.user.sub);
    const wasAdmin = user.role === 'Admin';
    const nextRole = body.role || user.role;
    if ((nextRole === 'Admin') !== wasAdmin && !isSuperAdmin(actor)) {
      return res.status(403).json({ error: 'Only the Super Admin can grant or remove admin access', code: 'SUPER_ADMIN_ONLY' });
    }
    if (isSelf) {
      const samePerms = !Array.isArray(body.permissions) || isSuperAdmin(user)
        || [...body.permissions].sort().join() === [...(user.permissions || [])].sort().join();
      const changes = (body.role && body.role !== user.role)
        || (body.adminType && body.adminType !== user.adminType)
        || (body.subAdminOffice && body.subAdminOffice !== user.subAdminOffice)
        || (body.status && body.status !== user.status)
        || !samePerms;
      if (changes) {
        return res.status(403).json({ error: 'You cannot change your own role, permissions or status', code: 'SELF_CHANGE' });
      }
      // Own profile edit: keep role / type / permissions exactly as they are.
      for (const k of ['role', 'adminType', 'subAdminOffice', 'permissions', 'status', 'departmentId', 'facultyId']) delete body[k];
    }

    // Students: remember the record before the edit, so promotions and other changes go into the record history.
    const recordBefore = user.role === 'Student' ? snapshotOf(user.toObject()) : null;
    if (body.name != null) user.name = body.name.trim();
    if (body.email != null) user.email = body.email.trim().toLowerCase();
    if (body.personalEmail !== undefined && user.role !== 'Admin') user.personalEmail = String(body.personalEmail || '').trim().toLowerCase();
    if (body.programId !== undefined) user.programId = body.programId || null;
    if (body.departmentId !== undefined) user.departmentId = body.departmentId || null;
    if (user.role === 'Student') {
      if (body.sectionId !== undefined) user.sectionId = body.sectionId || null;
      if (body.currentSemester !== undefined) user.currentSemester = Number(body.currentSemester) || 1;
      // A new program or semester without a matching section: place the student in one (courses follow the section).
      const placementChanged = String(recordBefore.programId || '') !== String(user.programId || '')
        || String(recordBefore.sectionId || '') !== String(user.sectionId || '')
        || Number(recordBefore.semester || 0) !== Number(user.currentSemester || 0);
      if (placementChanged && user.programId) {
        let keep = null;
        if (user.sectionId) keep = await ClassSection.findById(user.sectionId).lean();
        const explicit = body.sectionId !== undefined && body.sectionId;
        const fits = keep && String(keep.programId) === String(user.programId) && (explicit || (keep.semesterNumber || 1) === (user.currentSemester || 1));
        const placement = await resolveStudentSection({ programId: user.programId, sectionId: fits ? keep._id : null, semester: user.currentSemester, studentId: user._id });
        if (placement.error) return res.status(400).json({ error: placement.error, code: 'VALIDATION_ERROR' });
        user.sectionId = placement.section?._id || null;
        if (placement.section) user.currentSemester = placement.section.semesterNumber || user.currentSemester;
        req.placement = placement;
      } else if (placementChanged && !user.programId) {
        user.sectionId = null;
      }
      if (body.academicStatus) {
        if (body.academicStatus === 'Graduated' && user.academicStatus !== 'Graduated') user.graduatedAt = new Date();
        if (body.academicStatus !== 'Graduated') user.graduatedAt = undefined;
        user.academicStatus = body.academicStatus;
      }
    }
    user.role = nextRole;
    user.roles = [nextRole];

    if (nextRole === 'Admin') {
      const r = await adminFields(body, wasAdmin ? user : {});
      if (r.error) return res.status(400).json({ error: r.error, code: 'VALIDATION_ERROR' });
      user.set(r.fields);
    } else {
      user.permissions = ROLE_PRESETS[nextRole];
    }

    if (body.status && body.status !== user.status) {
      user.status = body.status;
      user.statusChangedAt = new Date();
      user.statusChangedBy = req.user.sub;
      if (body.status !== 'Active') endSessions(req, user);
    }
    if (body.password) {
      const problem = passwordProblem(body.password, await currentPolicy());
      if (problem) return res.status(400).json({ error: problem, code: 'WEAK_PASSWORD' });
      user.passwordHash = await bcrypt.hash(String(body.password), 12);
      user.mustChangePassword = !isSelf;
      endSessions(req, user);
    }
    await user.save();
    let enrollment;
    if (recordBefore && user.role === 'Student') {
      await recordChanges(user._id, { currentSemester: recordBefore.semester, sectionId: recordBefore.sectionId, programId: recordBefore.programId, academicStatus: recordBefore.status }, user, { source: 'User edit', by: req.user.sub });
      if (String(recordBefore.sectionId || '') !== String(user.sectionId || '')) {
        enrollment = user.sectionId
          ? await enrollFromSection(user, req.placement?.section || await ClassSection.findById(user.sectionId).lean(), req.user.sub)
          : { section: null, ...(await autoEnroll.syncStudent(user._id, req.user.sub)) };
        if (enrollment && req.placement) enrollment.sectionCreated = !!req.placement.created;
      }
    }
    res.json({ user: publicUser(user), enrollment });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: duplicateMessage(err) });
    next(err);
  }
}

/** Activate / deactivate / suspend. A non-active user cannot log in and is logged out everywhere at once. */
async function setUserStatus(req, res, next) {
  try {
    const actor = req.adminUser;
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (String(user._id) === String(req.user.sub)) {
      return res.status(403).json({ error: 'You cannot change your own status', code: 'SELF_CHANGE' });
    }
    const denied = guardTarget(actor, user);
    if (denied) return res.status(403).json({ error: denied, code: 'SUPER_ADMIN_ONLY' });

    const { status, reason } = req.body;
    user.status = status;
    user.statusReason = (reason || '').trim();
    user.statusChangedAt = new Date();
    user.statusChangedBy = req.user.sub;
    if (status !== 'Active') endSessions(req, user);
    await user.save();
    res.json({ user: publicUser(user) });
  } catch (err) { next(err); }
}

/** Sets a new password (given, or a generated one returned once). The user must change it at next login. */
async function resetPassword(req, res, next) {
  try {
    const actor = req.adminUser;
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    const denied = guardTarget(actor, user);
    if (denied) return res.status(403).json({ error: denied, code: 'SUPER_ADMIN_ONLY' });

    let temporaryPassword = null;
    let password = req.body.password;
    if (!password) {
      temporaryPassword = generateTempPassword();
      password = temporaryPassword;
    }
    const problem = passwordProblem(password, await currentPolicy());
    if (problem) return res.status(400).json({ error: problem, code: 'WEAK_PASSWORD' });

    user.passwordHash = await bcrypt.hash(String(password), 12);
    user.mustChangePassword = true;
    endSessions(req, user);
    await user.save();
    res.json({ success: true, message: 'Password reset. The user must choose a new one at next login.', temporaryPassword });
  } catch (err) { next(err); }
}

module.exports = {
  permissionCatalog,
  listUsers,
  suggestEmail,
  createUser,
  updateUser,
  setUserStatus,
  resetPassword,
};
