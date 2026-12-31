const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('../models/User');
const Course = require('../models/Course');
const Quiz = require('../models/Quiz');
const Application = require('../models/Application');

// Student leave applications still waiting for a decision (the one leave system; see architecture/13).
const OPEN_LEAVES = { type: 'Leave', status: mongoose.trusted({ $in: ['Submitted', 'InReview'] }) };
const FacultyMember = require('../models/FacultyMember');
const AdminAgenda = require('../models/AdminAgenda');
const AcademicFaculty = require('../models/AcademicFaculty');
const Department = require('../models/Department');
const DegreeProgram = require('../models/DegreeProgram');
const CatalogCourse = require('../models/CatalogCourse');
const CourseOffering = require('../models/CourseOffering');
const CourseEnrollment = require('../models/CourseEnrollment');
const { syncAssignedCourses } = require('../services/facultyCourseSync');
const { officialEmailFor } = require('../services/officialEmail');
const { photoFromDataUrl, setPhoto } = require('../services/profilePhotos');
const { generateTempPassword } = require('../services/passwords');
const teacherAcademics = require('../services/teacherAcademics');
const SystemSetting = require('../models/SystemSetting');
const { getSettings } = require('../services/settings');
const { hasPermission } = require('../constants/permissions');
const scope = require('../services/adminScope');

const ACADEMIC_FIELDS = ['facultyDepartmentAssignments', 'specialties', 'maxCreditHours'];
// Salary is private: only admins who manage teacher profiles see or set it.
const canSeeSalary = (user) => hasPermission(user, 'admin.teachers.manage', 'hr.staff.manage');
const SALARY_FIELDS = '+salary';
/** Visiting / Adjunct teachers are paid per lecture, everyone else monthly (unless the form says otherwise). */
function defaultSalaryBasis(empType) {
  return /visiting|adjunct|part/i.test(empType || '') ? 'PerLecture' : 'Monthly';
}
/** body.salary → { basis, amount, currency } | null (no amount = not set). */
function readSalary(raw, empType) {
  if (!raw || raw.amount === '' || raw.amount == null) return null;
  const amount = Number(raw.amount);
  if (!Number.isFinite(amount) || amount < 0) return null;
  const basis = ['Monthly', 'PerLecture'].includes(raw.basis) ? raw.basis : defaultSalaryBasis(empType);
  return { basis, amount: Math.round(amount), currency: 'PKR' };
}

const canEditAcademics = (user) => hasPermission(user, 'admin.teachers.manage', 'admin.teachers.academics');

/**
 * Reads the official academic part of a teacher profile from the body (only the fields present).
 * Associations are checked against the structure; specialties are cleaned; the shared specialty list grows.
 */
async function readAcademics(body = {}) {
  const out = {};
  if (body.facultyDepartmentAssignments !== undefined) {
    const { value, labels } = await teacherAcademics.normalizeAssociations(body.facultyDepartmentAssignments);
    out.facultyDepartmentAssignments = value;
    out.labels = labels;
  }
  if (body.specialties !== undefined) out.specialties = teacherAcademics.cleanSpecialties(body.specialties);
  if (body.maxCreditHours !== undefined) {
    const n = body.maxCreditHours === null || body.maxCreditHours === '' ? null : Number(body.maxCreditHours);
    out.maxCreditHours = n;
  }
  return out;
}

function academicError(res, err) {
  if (err instanceof teacherAcademics.AssignmentError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return true;
  }
  return false;
}

function agendaMinutes(timeStr = '') {
  const raw = String(timeStr || '');
  const [hPart, mPart] = raw.replace(/(AM|PM)/i, '').trim().split(':');
  let h = Number(hPart) || 0;
  const m = Number(mPart) || 0;
  if (/PM/i.test(raw) && h !== 12) h += 12;
  if (/AM/i.test(raw) && h === 12) h = 0;
  return h * 60 + m;
}

function markAgendaNow(items) {
  if (!items.length) return items;
  const nowMins = new Date().getHours() * 60 + new Date().getMinutes();
  let best = 0;
  items.forEach((row, i) => {
    if (agendaMinutes(row.time) <= nowMins) best = i;
  });
  return items.map((row, i) => ({ ...row, now: i === best }));
}

function deptShort(department = '') {
  const map = {
    'Computer Science': 'CS',
    'Artificial Intelligence': 'AI',
    'Software Engineering': 'SE',
    'Electrical Engineering': 'EE',
    'Business Administration': 'BBA',
  };
  return map[department] || String(department).slice(0, 3).toUpperCase() || 'GEN';
}

function facultyLabel(faculty = '') {
  return String(faculty).replace(/^Faculty of\s+/i, '').trim() || faculty || 'General';
}

function tabKeysFor(doc) {
  const keys = ['all'];
  const unit = `${doc.professional?.faculty || ''} ${doc.professional?.department || ''}`.toLowerCase();
  if (/comput|cs|ai|software/.test(unit)) keys.push('computing');
  if (/engineer|ee|electrical/.test(unit)) keys.push('engineering');
  if (/business|bba|mba/.test(unit)) keys.push('business');
  if (doc.academic?.researchSupervisor) keys.push('research');
  return keys;
}

function mapCourse(c = {}) {
  const name = c.name || `${c.code || ''} ${c.title || ''}`.trim();
  const code = c.code || (name.split(/\s+/)[0] || 'CRS');
  const title = c.title || name.replace(/^\S+\s*/, '') || name;
  return {
    code,
    title,
    name,
    type: c.type || 'Theory',
    credits: Number(c.credits) || 0,
    cr: Number(c.credits) || 0,
    section: c.section || '',
  };
}

/** What each teacher teaches right now, from the live course offerings (primary) and allocations (assistant). */
async function liveCoursesByUser(userIds) {
  const ids = userIds.filter(Boolean);
  const out = new Map();
  if (!ids.length) return out;
  const add = (uid, o, role) => {
    const c = o?.catalogCourseId;
    if (!c) return;
    const list = out.get(String(uid)) || [];
    const key = `${c.code}|${o.sectionId?.name || ''}`;
    if (list.some((x) => x.key === key)) return;
    list.push({
      key, code: c.code, title: c.title, name: `${c.code} ${c.title}`, type: o.teachingType || 'Theory', credits: Number(c.creditHours) || 0,
      section: [o.sectionId?.name, o.semesterId?.name].filter(Boolean).join(' · '), role,
    });
    out.set(String(uid), list);
  };
  const populate = [
    { path: 'catalogCourseId', select: 'code title creditHours' },
    { path: 'sectionId', select: 'name' },
    { path: 'semesterId', select: 'name' },
  ];
  const live = mongoose.trusted({ $in: ['Planned', 'Active'] });
  const offerings = await CourseOffering.find({ teacherId: mongoose.trusted({ $in: ids }), status: live }).populate(populate).lean();
  offerings.forEach((o) => add(o.teacherId, o, 'Primary'));
  const CourseAllocation = require('../models/CourseAllocation');
  const assists = await CourseAllocation.find({ teacherId: mongoose.trusted({ $in: ids }), status: 'Active', instructorRole: 'Assistant' })
    .populate({ path: 'offeringId', populate }).lean();
  assists.forEach((a) => { if (a.offeringId && ['Planned', 'Active'].includes(a.offeringId.status)) add(a.teacherId, a.offeringId, 'Assistant'); });
  return out;
}

function toListItem(doc, { withSalary = false, live = [] } = {}) {
  const liveKeys = new Set(live.map((c) => c.code));
  const courses = [...live.map(mapCourse), ...(doc.academic?.courses || []).filter((c) => !liveKeys.has(c.code)).map(mapCourse)];
  const credits = courses.reduce((n, c) => n + (Number(c.credits) || 0), 0);
  const roles = [];
  if (doc.academic?.academicAdvisor) roles.push('Academic Advisor');
  if (doc.academic?.researchSupervisor) roles.push('Research Supervisor');
  const faculty = facultyLabel(doc.professional?.faculty);
  const dept = deptShort(doc.professional?.department);
  const designation = doc.professional?.designation || '';
  const empType = doc.professional?.empType || '';

  return {
    _id: doc._id,
    id: doc.facultyId,
    facultyId: doc.facultyId,
    employeeId: doc.employeeId,
    userId: doc.userId,
    name: doc.displayName,
    email: doc.personal?.officialEmail || '',
    mobile: doc.personal?.mobile || '',
    office: doc.professional?.office || '',
    faculty,
    dept,
    facultyDept: `${faculty} — ${dept}`,
    designation,
    empType,
    designationType: [designation, empType].filter(Boolean).join(' — '),
    coursesCount: courses.length,
    credits,
    status: doc.status || (doc.professional?.statusActive === false ? 'Inactive' : 'Active'),
    tabKeys: tabKeysFor(doc),
    courses,
    roles,
    orcid: doc.research?.orcid || '—',
    specialization: doc.research?.specialization || doc.professional?.specialization || '—',
    pubs: {
      journals: doc.research?.journalCount || 0,
      conferences: doc.research?.conferenceCount || 0,
    },
    recentPaper: doc.research?.recentPaper || '—',
    photo: doc.photo || '',
    personal: doc.personal,
    professional: doc.professional,
    qualifications: doc.qualifications || [],
    academic: doc.academic,
    research: doc.research,
    facultyDepartmentAssignments: doc.facultyDepartmentAssignments || [],
    specialties: doc.specialties || [],
    maxCreditHours: doc.maxCreditHours ?? null,
    ...(withSalary ? { salary: doc.salary || null } : {}),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function buildDisplayName(personal = {}, designation = '') {
  const full = [personal.firstName, personal.middleName, personal.lastName].filter(Boolean).join(' ').trim();
  let prefix = '';
  if (/^lecturer/i.test(designation)) prefix = 'Engr.';
  else if (/professor/i.test(designation)) prefix = 'Dr.';
  return `${prefix} ${full}`.replace(/\s+/g, ' ').trim() || full || personal.officialEmail;
}

async function nextIds() {
  const year = new Date().getFullYear();
  const count = await FacultyMember.countDocuments();
  const n = String(count + 1).padStart(3, '0');
  return {
    facultyId: `FAC-${year}-${n}`,
    employeeId: `EMP-${year}-${300 + count + 1}`,
  };
}

/** The same figures for a Coordinator or Dean: only their own departments, without the office-only ones. */
async function scopedStats(req, res) {
  const me = req.authUser;
  const { trusted: t } = mongoose;
  const [faculties, offerings, teacherIds, studentScope] = await Promise.all([scope.facultyIdsOf(me), scope.offeringIdsOf(me), scope.teacherIdsOf(me), scope.studentFilter(me)]);
  const students = { role: 'Student', ...studentScope };
  const own = scope.deptFilter(me);
  const [studentCount, teachers, activeFaculty, departments, programs, catalogCourses, courses, activeOfferings, enrollments, newStudentsLast30d] = await Promise.all([
    User.countDocuments(students),
    User.countDocuments({ role: 'Teacher', _id: t({ $in: teacherIds }) }),
    FacultyMember.countDocuments({ status: 'Active', userId: t({ $in: teacherIds }) }),
    Department.countDocuments({ status: 'Active', ...scope.deptFilter(me, '_id') }),
    DegreeProgram.countDocuments({ status: 'Active', ...own }),
    CatalogCourse.countDocuments({ ...own }),
    CatalogCourse.countDocuments({ status: 'Active', ...own }),
    CourseOffering.countDocuments({ status: t({ $in: ['Planned', 'Active'] }), _id: t({ $in: offerings }) }),
    CourseEnrollment.countDocuments({ status: 'Enrolled', offeringId: t({ $in: offerings }) }),
    User.countDocuments({ ...students, createdAt: t({ $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) }) }),
  ]);
  res.json({ stats: { students: studentCount, teachers, facultyProfiles: activeFaculty, activeFaculty, faculties: faculties.length, departments, programs, courses, catalogCourses, offerings: activeOfferings, enrollments, enrollmentSeats: enrollments, newStudentsLast30d, scoped: true } });
}

async function getAdminStats(req, res, next) {
  try {
    if (scope.isScoped(req.authUser)) return await scopedStats(req, res);
    const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [
      students,
      teachers,
      facultyProfiles,
      activeFaculty,
      facultyDocs,
      academicFaculties,
      departments,
      programs,
      catalogCourses,
      activeCatalogCourses,
      lmsCourses,
      activeOfferings,
      activeEnrollments,
      quizzes,
      pendingLeaves,
      newStudentsLast30d,
    ] = await Promise.all([
      User.countDocuments({ role: 'Student' }),
      User.countDocuments({ role: 'Teacher' }),
      FacultyMember.countDocuments(),
      FacultyMember.countDocuments({ status: 'Active' }),
      FacultyMember.find().select('professional.empType').lean(),
      AcademicFaculty.countDocuments({ status: 'Active' }),
      Department.countDocuments({ status: 'Active' }),
      DegreeProgram.countDocuments({ status: 'Active' }),
      CatalogCourse.countDocuments(),
      CatalogCourse.countDocuments({ status: 'Active' }),
      Course.countDocuments(),
      CourseOffering.countDocuments({ status: mongoose.trusted({ $in: ['Planned', 'Active'] }) }),
      CourseEnrollment.countDocuments({ status: 'Enrolled' }),
      Quiz.countDocuments(),
      Application.countDocuments(OPEN_LEAVES),
      User.countDocuments({ role: 'Student', createdAt: mongoose.trusted({ $gte: since30d }) }),
    ]);

    const permanent = facultyDocs.filter((f) =>
      /permanent|full-time/i.test(f.professional?.empType || ''),
    ).length;
    const visiting = facultyDocs.filter((f) =>
      /visiting|adjunct|part/i.test(f.professional?.empType || ''),
    ).length;

    res.json({
      stats: {
        students,
        teachers: Math.max(teachers, facultyProfiles),
        facultyProfiles,
        activeFaculty,
        permanent,
        visiting,
        faculties: academicFaculties,
        departments,
        programs,
        courses: activeCatalogCourses,
        catalogCourses,
        lmsCourses,
        offerings: activeOfferings,
        enrollments: activeEnrollments,
        enrollmentSeats: activeEnrollments,
        quizzes,
        pendingLeaves,
        newStudentsLast30d,
        newAdmissions: newStudentsLast30d,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function getDashboardExtras(req, res, next) {
  try {
    const me = req.authUser;
    const may = (...keys) => !scope.isScoped(me) && hasPermission(me, ...keys);
    const today = new Date().getDay();
    const [
      agenda,
      pendingLeaves,
      recentLeaves,
      facultyCount,
      studentCount,
      academicFacultyCount,
      departmentCount,
      catalogCount,
      unassignedOfferings,
    ] = await Promise.all([
      AdminAgenda.find().sort({ time: 1 }).limit(40).lean(),
      Application.countDocuments(OPEN_LEAVES),
      Application.find(OPEN_LEAVES).sort({ createdAt: -1 }).limit(5).populate('studentId', 'name').select('studentId leaveType fromDate toDate subject').lean(),
      FacultyMember.countDocuments(),
      User.countDocuments({ role: 'Student' }),
      AcademicFaculty.countDocuments({ status: 'Active' }),
      Department.countDocuments({ status: 'Active' }),
      CatalogCourse.countDocuments({ status: 'Active' }),
      CourseOffering.countDocuments({
        status: mongoose.trusted({ $in: ['Planned', 'Active'] }),
        $or: mongoose.trusted([{ teacherId: null }, { teacherId: mongoose.trusted({ $exists: false }) }]),
      }),
    ]);

    const todaySchedule = markAgendaNow(
      agenda
        .filter((a) => a.day == null || a.day === today)
        .map((a, i) => ({
          id: a._id,
          time: a.time,
          title: a.title,
          meta: a.meta || '',
          accent: a.accent || ['teal', 'blue', 'amber'][i % 3],
          now: false,
        })),
    );

    const markedDays = [];
    const now = new Date();
    agenda.forEach((a) => {
      if (a.day == null) return;
      const diff = a.day - now.getDay();
      const markDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff);
      if (markDate.getMonth() === now.getMonth()) {
        markedDays.push(markDate.getDate());
      }
    });
    if (todaySchedule.length && !markedDays.includes(now.getDate())) {
      markedDays.push(now.getDate());
    }

    const reminders = [];
    const seesLeaves = may('student_affairs.applications.view', 'student_affairs.applications.review');
    if (pendingLeaves > 0 && seesLeaves) {
      reminders.push({
        id: 'leaves',
        tone: 'amber',
        title: 'Pending student leave',
        detail: `${pendingLeaves} application${pendingLeaves === 1 ? '' : 's'} waiting for review`,
      });
    }
    if (unassignedOfferings > 0 && may('admin.allocation.view', 'admin.offerings.view')) {
      reminders.push({
        id: 'offerings',
        tone: 'amber',
        title: 'Offerings need teachers',
        detail: `${unassignedOfferings} active offering${unassignedOfferings === 1 ? '' : 's'} without allocation`,
      });
    }
    if ((academicFacultyCount === 0 || departmentCount === 0) && may('admin.faculties.create', 'admin.departments.create')) {
      reminders.push({
        id: 'structure',
        tone: 'navy',
        title: 'Complete university structure',
        detail: 'Add faculties and departments under University Structure',
      });
    }
    if (catalogCount === 0 && may('admin.courses.create')) {
      reminders.push({
        id: 'catalog',
        tone: 'teal',
        title: 'No catalog courses yet',
        detail: 'Create courses under Academic Management → Courses',
      });
    }
    if (facultyCount === 0 && may('admin.teachers.manage')) {
      reminders.push({
        id: 'faculty',
        tone: 'navy',
        title: 'No faculty profiles yet',
        detail: 'Add your first faculty member from Teachers / Faculty',
      });
    }
    if (studentCount === 0 && may('admin.students.manage', 'admin.users.create')) {
      reminders.push({
        id: 'students',
        tone: 'teal',
        title: 'No students registered',
        detail: 'Student accounts will appear under Students',
      });
    }
    if (seesLeaves) recentLeaves.slice(0, 2).forEach((l) => {
      reminders.push({
        id: `leave-${l._id}`,
        tone: 'amber',
        title: `Leave: ${l.studentId?.name || 'Student'}`,
        detail: l.subject || l.leaveType || 'Leave application',
      });
    });

    res.json({
      todaySchedule,
      reminders: reminders.slice(0, 6),
      pendingLeaves: seesLeaves ? pendingLeaves : 0,
      markedDays: [...new Set(markedDays)].sort((a, b) => a - b),
    });
  } catch (err) {
    next(err);
  }
}

async function listFaculty(req, res, next) {
  try {
    const withSalary = canSeeSalary(req.authUser);
    const mine = await scope.teacherIdsOf(req.authUser);
    const docs = await FacultyMember.find(mine ? { userId: mongoose.trusted({ $in: mine }) } : {}).select(withSalary ? SALARY_FIELDS : '').sort({ createdAt: -1 }).lean();
    const live = await liveCoursesByUser(docs.map((d) => d.userId));
    res.json({ faculty: docs.map((d) => toListItem(d, { withSalary, live: live.get(String(d.userId)) || [] })) });
  } catch (err) {
    next(err);
  }
}

async function getFaculty(req, res, next) {
  try {
    const withSalary = canSeeSalary(req.authUser);
    const doc = await FacultyMember.findById(req.params.id).select(withSalary ? SALARY_FIELDS : '').lean();
    if (!doc) return res.status(404).json({ error: 'Faculty member not found' });
    if (doc.userId ? !(await scope.mayUse(req.authUser, 'teacher', doc.userId)) : scope.isScoped(req.authUser)) return scope.deny(res);
    const live = await liveCoursesByUser([doc.userId]);
    res.json({ faculty: toListItem(doc, { withSalary, live: live.get(String(doc.userId)) || [] }) });
  } catch (err) {
    next(err);
  }
}

async function createFaculty(req, res, next) {
  try {
    const body = req.body || {};
    const personal = body.personal || {};
    const professional = body.professional || {};
    const academic = body.academic || {};
    const research = body.research || {};
    const qualifications = Array.isArray(body.qualifications) ? body.qualifications : [];

    if (!personal.firstName || !personal.lastName) {
      return res.status(400).json({ error: 'First name and last name are required' });
    }
    // The official email is always made from the name (middle.first@feham.edu), never typed.
    const officialEmail = await officialEmailFor('Teacher', personal);
    personal.officialEmail = officialEmail;
    if (ACADEMIC_FIELDS.some((f) => body[f] !== undefined) && !canEditAcademics(req.authUser)) {
      return res.status(403).json({ error: 'You do not have permission to set faculty / department associations or specialties', code: 'MISSING_PERMISSION' });
    }
    const academics = await readAcademics(body);
    if (body.facultyDepartmentAssignments !== undefined) {
      if (!academics.facultyDepartmentAssignments.length) {
        return res.status(400).json({ error: 'Choose at least one faculty and one of its departments', code: 'VALIDATION_ERROR' });
      }
      // Older screens read the first faculty / department as text.
      professional.faculty = academics.labels.faculties.join(', ');
      professional.department = academics.labels.departments.join(', ');
    }
    if (!professional.faculty || !professional.department || !professional.designation) {
      return res.status(400).json({ error: 'Faculty, department, and designation are required' });
    }

    const photoFile = photoFromDataUrl(body.photo); // refuses a broken picture before anything is saved
    const existingFaculty = await FacultyMember.findOne({ 'personal.officialEmail': officialEmail });
    if (existingFaculty) {
      return res.status(409).json({ error: 'A faculty profile with this email already exists' });
    }

    const ids = body.facultyId && body.employeeId
      ? { facultyId: body.facultyId, employeeId: body.employeeId }
      : await nextIds();

    // Teacher login: official email + a random one-time password (shown once); it must be changed at first login.
    const loginPassword = generateTempPassword();
    const passwordHash = await bcrypt.hash(loginPassword, 12);
    const displayName = buildDisplayName(personal, professional.designation);

    const departmentId = academics.facultyDepartmentAssignments?.[0]?.departmentIds?.[0]
      || body.departmentId || professional.departmentId || null;
    const programId = body.programId || (Array.isArray(academic.programIds) && academic.programIds[0]) || null;

    let user = await User.findOne({ email: officialEmail });
    if (user) {
      if (user.role !== 'Teacher') {
        return res.status(409).json({ error: 'Email is already registered under another role' });
      }
      user.passwordHash = passwordHash;
      user.mustChangePassword = true;
      user.refreshTokenHash = null;
      user.name = displayName.replace(/^(Dr\.|Engr\.)\s+/i, '') || user.name;
      if (departmentId) user.departmentId = departmentId;
      if (programId) user.programId = programId;
      await user.save();
    } else {
      user = await User.create({
        name: displayName.replace(/^(Dr\.|Engr\.)\s+/i, ''),
        email: officialEmail,
        personalEmail: String(personal.personalEmail || '').trim().toLowerCase(),
        passwordHash,
        mustChangePassword: true,
        role: 'Teacher',
        ...(departmentId ? { departmentId } : {}),
        ...(programId ? { programId } : {}),
      });
    }

    const status = professional.statusActive === false ? 'Inactive' : (body.status || 'Active');
    const courses = (academic.courses || []).map(mapCourse);

    const doc = await FacultyMember.create({
      facultyId: ids.facultyId,
      employeeId: ids.employeeId,
      userId: user._id,
      photo: photoFile ? '' : body.photo || '',
      displayName: buildDisplayName(personal, professional.designation),
      status,
      personal: {
        ...personal,
        officialEmail,
      },
      professional: {
        ...professional,
        experience: Number(professional.experience) || 0,
        statusActive: professional.statusActive !== false,
      },
      qualifications,
      salary: canSeeSalary(req.authUser) ? readSalary(body.salary, professional.empType) : null,
      ...(academics.facultyDepartmentAssignments ? { facultyDepartmentAssignments: academics.facultyDepartmentAssignments } : {}),
      ...(academics.specialties ? { specialties: academics.specialties } : {}),
      ...(academics.maxCreditHours !== undefined ? { maxCreditHours: academics.maxCreditHours } : {}),
      academic: {
        faculty: academic.faculty || professional.faculty,
        department: academic.department || professional.department,
        session: academic.session || '',
        programs: academic.programs || [],
        semesters: academic.semesters || [],
        sections: academic.sections || [],
        courses,
        teachingType: academic.teachingType || 'Theory + Lab',
        academicAdvisor: !!academic.academicAdvisor,
        researchSupervisor: !!academic.researchSupervisor,
        officeHours: academic.officeHours || [],
      },
      research: {
        orcid: research.orcid || '',
        googleScholar: research.googleScholar || '',
        researchGate: research.researchGate || '',
        specialization: research.specialization || professional.specialization || '',
        interests: research.interests || '',
        journalCount: Number(research.journalCount) || 0,
        conferenceCount: Number(research.conferenceCount) || 0,
        recentPaper: research.recentPaper || '',
        hIndex: Number(research.hIndex) || 0,
      },
    });

    await syncAssignedCourses(user._id, courses);
    // The profile is saved by now: a photo that cannot be stored must not undo it (it can be added again later).
    if (photoFile) {
      try { doc.photo = await setPhoto(user._id, photoFile); } catch (err) { console.error('Teacher photo not stored:', err.message); }
    }

    res.status(201).json({
      faculty: toListItem(doc.toObject(), { withSalary: canSeeSalary(req.authUser) }),
      temporaryPassword: loginPassword,
      loginEmail: officialEmail,
      message: `Faculty created. Teacher login — Email: ${officialEmail} · One-time password: ${loginPassword} (must be changed at first login)`,
    });
  } catch (err) {
    if (academicError(res, err)) return;
    if (err.code === 11000) {
      return res.status(409).json({ error: 'Faculty or employee ID already exists' });
    }
    next(err);
  }
}

async function updateFaculty(req, res, next) {
  try {
    const withSalary = canSeeSalary(req.authUser);
    const doc = await FacultyMember.findById(req.params.id).select(withSalary ? SALARY_FIELDS : '');
    if (!doc) return res.status(404).json({ error: 'Faculty member not found' });

    const body = req.body || {};
    if (withSalary && body.salary !== undefined) doc.salary = readSalary(body.salary, body.professional?.empType || doc.professional?.empType);
    let labels = null;
    if (ACADEMIC_FIELDS.some((f) => body[f] !== undefined)) {
      if (!canEditAcademics(req.authUser)) {
        return res.status(403).json({ error: 'You do not have permission to change faculty / department associations or specialties', code: 'MISSING_PERMISSION' });
      }
      const academics = await readAcademics(body);
      if (academics.facultyDepartmentAssignments) {
        if (!academics.facultyDepartmentAssignments.length) {
          return res.status(400).json({ error: 'Choose at least one faculty and one of its departments', code: 'VALIDATION_ERROR' });
        }
        doc.facultyDepartmentAssignments = academics.facultyDepartmentAssignments;
        labels = academics.labels;
        // The account's department follows the first association; existing course assignments are not touched.
        if (doc.userId) {
          await User.findByIdAndUpdate(doc.userId, { departmentId: academics.facultyDepartmentAssignments[0].departmentIds[0] });
        }
      }
      if (academics.specialties) doc.specialties = academics.specialties;
      if (academics.maxCreditHours !== undefined) doc.maxCreditHours = academics.maxCreditHours;
    }
    const photoFile = doc.userId ? photoFromDataUrl(body.photo) : null;
    if (body.photo !== undefined && !photoFile) doc.photo = body.photo;
    if (body.status) doc.status = body.status;
    if (body.personal) {
      doc.personal = { ...doc.personal.toObject?.() || doc.personal, ...body.personal };
      if (body.personal.officialEmail) {
        doc.personal.officialEmail = String(body.personal.officialEmail).toLowerCase().trim();
      }
    }
    if (body.professional) {
      const pro = { ...body.professional };
      // With official associations, the faculty / department text always follows them.
      if (doc.facultyDepartmentAssignments?.length) { delete pro.faculty; delete pro.department; }
      doc.professional = { ...doc.professional.toObject?.() || doc.professional, ...pro };
      if (body.professional.experience != null) {
        doc.professional.experience = Number(body.professional.experience) || 0;
      }
    }
    if (labels) {
      // Older screens read the faculty / department as text.
      doc.professional.faculty = labels.faculties.join(', ');
      doc.professional.department = labels.departments.join(', ');
    }
    if (body.qualifications) doc.qualifications = body.qualifications;
    if (body.academic) {
      const academic = { ...doc.academic.toObject?.() || doc.academic, ...body.academic };
      if (body.academic.courses) academic.courses = body.academic.courses.map(mapCourse);
      doc.academic = academic;
    }
    if (body.research) {
      doc.research = {
        ...doc.research.toObject?.() || doc.research,
        ...body.research,
        journalCount: Number(body.research.journalCount ?? doc.research.journalCount) || 0,
        conferenceCount: Number(body.research.conferenceCount ?? doc.research.conferenceCount) || 0,
        hIndex: Number(body.research.hIndex ?? doc.research.hIndex) || 0,
      };
    }

    doc.displayName = buildDisplayName(doc.personal, doc.professional?.designation);
    if (body.status) {
      doc.status = body.status;
      if (body.professional?.statusActive === undefined) {
        doc.professional.statusActive = body.status === 'Active';
      }
    } else if (doc.professional?.statusActive === false && doc.status === 'Active') {
      doc.status = 'Inactive';
    } else if (doc.professional?.statusActive !== false && doc.status === 'Inactive') {
      doc.status = 'Active';
    }

    await doc.save();
    if (photoFile) doc.photo = await setPhoto(doc.userId, photoFile);

    if (doc.userId && doc.academic?.courses?.length) {
      await syncAssignedCourses(doc.userId, doc.academic.courses);
    }

    const live = await liveCoursesByUser([doc.userId]);
    res.json({ faculty: toListItem(doc.toObject(), { withSalary, live: live.get(String(doc.userId)) || [] }) });
  } catch (err) {
    if (academicError(res, err)) return;
    next(err);
  }
}

/** Only the official academic part (associations, specialties, workload limit): for staff with admin.teachers.academics. */
async function updateFacultyAcademics(req, res, next) {
  const body = req.body || {};
  req.body = Object.fromEntries(ACADEMIC_FIELDS.filter((f) => body[f] !== undefined).map((f) => [f, body[f]]));
  if (!Object.keys(req.body).length) return res.status(400).json({ error: 'Nothing to update', code: 'VALIDATION_ERROR' });
  return updateFaculty(req, res, next);
}

async function listSpecialties(req, res, next) {
  try {
    res.json({ items: await teacherAcademics.specialtyCatalog() });
  } catch (err) { next(err); }
}

/** Adds a specialty to the shared list (no duplicates, case-insensitive). */
async function addSpecialty(req, res, next) {
  try {
    const [name] = teacherAcademics.cleanSpecialties([req.body?.name]);
    if (!name || name.length < 2) return res.status(400).json({ error: 'Specialty name must be 2–60 characters', code: 'VALIDATION_ERROR' });
    const current = await teacherAcademics.specialtyCatalog();
    const existing = current.find((s) => s.toLowerCase() === name.toLowerCase());
    if (existing) return res.json({ item: existing, created: false, items: current });
    const settings = await getSettings();
    const list = teacherAcademics.cleanSpecialties([...(settings.specialtyCatalog || teacherAcademics.DEFAULT_SPECIALTIES), name]);
    await SystemSetting.updateOne({ key: 'global' }, { $set: { specialtyCatalog: list, updatedBy: req.user.sub } });
    res.status(201).json({ item: name, created: true, items: await teacherAcademics.specialtyCatalog() });
  } catch (err) { next(err); }
}

async function deleteFaculty(req, res, next) {
  try {
    const doc = await FacultyMember.findByIdAndDelete(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Faculty member not found' });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
}

/** Legacy list of Teacher users (accounts only). Prefer /faculty for profiles. */
async function listTeachers(req, res, next) {
  try {
    const mine = await scope.teacherIdsOf(req.authUser);
    const teachers = await User.find({ role: 'Teacher', ...(mine ? { _id: mongoose.trusted({ $in: mine }) } : {}) })
      .select('name email teachingCourses createdAt')
      .sort({ createdAt: -1 })
      .lean();
    res.json({ teachers });
  } catch (err) {
    next(err);
  }
}

async function listStudents(req, res, next) {
  try {
    const students = await User.find({ role: 'Student', ...(await scope.studentFilter(req.authUser)) })
      .select('name email enrolledCourses createdAt streak rollNumber programId currentSemester status')
      .populate('programId', 'name code')
      .sort({ createdAt: -1 })
      .lean();
    res.json({ students });
  } catch (err) {
    next(err);
  }
}

async function listAgenda(req, res, next) {
  try {
    const items = await AdminAgenda.find().sort({ time: 1 }).lean();
    res.json({ items });
  } catch (err) {
    next(err);
  }
}

async function createAgenda(req, res, next) {
  try {
    const { title, time, meta, day, accent } = req.body || {};
    if (!title || !time) return res.status(400).json({ error: 'title and time are required' });
    const item = await AdminAgenda.create({
      title: String(title).trim(),
      time: String(time).trim(),
      meta: (meta || '').trim(),
      day: day == null || day === '' ? null : Number(day),
      accent: accent || 'teal',
      createdBy: req.user.sub,
    });
    res.status(201).json({ item });
  } catch (err) {
    next(err);
  }
}

async function deleteAgenda(req, res, next) {
  try {
    const item = await AdminAgenda.findByIdAndDelete(req.params.id);
    if (!item) return res.status(404).json({ error: 'Agenda item not found' });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getAdminStats,
  getDashboardExtras,
  listFaculty,
  getFaculty,
  createFaculty,
  updateFaculty,
  updateFacultyAcademics,
  listSpecialties,
  addSpecialty,
  deleteFaculty,
  listTeachers,
  listStudents,
  listAgenda,
  createAgenda,
  deleteAgenda,
};
