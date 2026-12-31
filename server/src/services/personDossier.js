/**
 * Admin AI "person lookup": find any student or teacher from whatever the admin typed (name or part of it, email,
 * roll / registration number, faculty or employee id, CNIC, phone, admission application number) and build their
 * complete record from the database. This is the retrieval step of the admin assistant (retrieval-augmented
 * generation over the live database): the AI answers only from what is returned here, never from memory.
 *
 * Access follows the admin's permissions: students need a student/user/records view permission, teachers a
 * teacher/user view permission; a Department Coordinator sees only their own department. Salary is shown only to
 * staff who manage teachers. Fees are not stored in Feham, and the record says so instead of inventing figures.
 */
const mongoose = require('mongoose');
const User = require('../models/User');
const FacultyMember = require('../models/FacultyMember');
const AdmissionApplication = require('../models/AdmissionApplication');
const DegreeProgram = require('../models/DegreeProgram');
const Department = require('../models/Department');
const AcademicFaculty = require('../models/AcademicFaculty');
const AdmissionBatch = require('../models/AdmissionBatch');
const AcademicSession = require('../models/AcademicSession');
const ClassSection = require('../models/ClassSection');
const CourseEnrollment = require('../models/CourseEnrollment');
const CourseOffering = require('../models/CourseOffering');
const Application = require('../models/Application');
const ImprovementRequest = require('../models/ImprovementRequest');
const StudentRecordEvent = require('../models/StudentRecordEvent');
const CourseFeedback = require('../models/CourseFeedback');
const TeacherAttendance = require('../models/TeacherAttendance');
const MakeupRequest = require('../models/MakeupRequest');
const Quiz = require('../models/Quiz');
const { hasPermission, isSuperAdmin } = require('../constants/permissions');
const { officeAccess } = require('./offeringScope');
const { studentRecord } = require('./studentRecord');
const { riskFor, worstLevel } = require('./riskSignals');
const ta = require('./teacherAcademics');

const t = mongoose.trusted;
const str = (v) => (v == null ? '' : String(v));
const LIVE = ['Planned', 'Active'];
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);

/** What this admin may look up. */
function accessFor(user) {
  return {
    students: officeAccess(user, ['admin.students.view', 'admin.students.manage', 'admin.users.view', 'admin.records.view'], ['dept.students.view', 'dept.students.manage']),
    teachers: officeAccess(user, ['admin.teachers.view', 'admin.teachers.manage', 'admin.users.view'], ['dept.teachers.view', 'dept.teachers.manage']),
    salary: isSuperAdmin(user) || hasPermission(user, 'admin.teachers.manage'),
  };
}
const canSearch = (access) => access.students.any || access.teachers.any;

async function deptProgramIds(deptIds) {
  return (await DegreeProgram.find({ departmentId: t({ $in: deptIds }) }).select('_id').lean()).map((p) => p._id);
}

/** Is this student / teacher inside the admin's departments (for Coordinators and Deans)? */
async function inScope(user, access) {
  if (user.role === 'Student') {
    if (!access.students.any) return false;
    if (access.students.all) return true;
    return (await deptProgramIds(access.students.depts)).some((p) => str(p) === str(user.programId));
  }
  if (user.role === 'Teacher') {
    if (!access.teachers.any) return false;
    if (access.teachers.all) return true;
    if (access.teachers.depts.includes(str(user.departmentId))) return true;
    return !!(await FacultyMember.exists({ userId: user._id, 'facultyDepartmentAssignments.departmentIds': t({ $in: access.teachers.depts }) }));
  }
  return false;
}

/**
 * Search students and teachers by anything the admin typed. Every word of a name must appear (any order);
 * ids match with or without dashes and spaces. Returns at most `limit` short cards.
 */
const FILLER = new Set(('show me give get find search look up lookup tell about details detail info information '
  + 'record records report reports profile full complete pdf download of the a an for on please plz student students '
  + 'teacher teachers faculty person whose who is named name with id roll number no '
  + 'ka ki ke ko k kya hai ha hain hn btao bata batao dikhao do de chahiye mujhe iska uska iski uski').split(' '));

async function searchPeople(rawQ, access, { role = '', limit = 10 } = {}) {
  const q = String(rawQ || '').trim().slice(0, 80);
  if (q.length < 2) return [];
  const roles = [];
  if (access.students.any && role !== 'Teacher') roles.push('Student');
  if (access.teachers.any && role !== 'Student') roles.push('Teacher');
  if (!roles.length) return [];

  // "show me the report of syed hassan" → "syed hassan": request words are not part of anyone's name.
  const allWords = q.split(/\s+/).filter(Boolean);
  const kept = allWords.filter((w) => !FILLER.has(w.toLowerCase().replace(/[^a-z]/g, '')));
  const words = (kept.length ? kept : allWords).slice(0, 6);
  const core = words.join(' ');
  const compact = core.replace(/[\s\-_/]/g, '');
  // "bscsf271" finds "BSCS-F27-1": each character may be followed by a dash or space.
  const loose = compact.length >= 3 ? new RegExp(compact.split('').map(escape).join('[\\s\\-_/]?'), 'i') : null;
  const rx = (r) => t({ $regex: r.source, $options: 'i' });
  const nameAll = { $and: words.map((w) => ({ name: rx(new RegExp(escape(w), 'i')) })) };

  const or = [nameAll, { email: rx(new RegExp(escape(core), 'i')) }, { personalEmail: rx(new RegExp(escape(core), 'i')) }];
  if (loose) or.push({ rollNumber: rx(loose) }, { registrationNo: rx(loose) });

  // Ids and contact details that live on other records point back to the account.
  const [profiles, admissions] = await Promise.all([
    FacultyMember.find({ userId: t({ $ne: null }), $or: [
      ...(loose ? [{ facultyId: rx(loose) }, { employeeId: rx(loose) }, { 'personal.cnic': rx(loose) }, { 'personal.mobile': rx(loose) }] : []),
      { $and: words.map((w) => ({ displayName: rx(new RegExp(escape(w), 'i')) })) },
    ] }).select('userId').limit(50).lean(),
    loose ? AdmissionApplication.find({ studentUserId: t({ $ne: null }), $or: [
      { cnic: rx(loose) }, { phone: rx(loose) }, { applicationNo: rx(loose) },
    ] }).select('studentUserId').limit(50).lean() : [],
  ]);
  const linked = [...profiles.map((p) => p.userId), ...admissions.map((a) => a.studentUserId)];
  if (linked.length) or.push({ _id: t({ $in: linked }) });
  if (mongoose.isValidObjectId(core)) or.push({ _id: core });

  const filter = { role: t({ $in: roles }), $or: or };
  // Coordinators and Deans: only the students and teachers of their departments.
  const scopeOr = [];
  if (roles.includes('Student')) {
    scopeOr.push(access.students.all ? { role: 'Student' } : { role: 'Student', programId: t({ $in: await deptProgramIds(access.students.depts) }) });
  }
  if (roles.includes('Teacher')) {
    if (access.teachers.all) scopeOr.push({ role: 'Teacher' });
    else {
      const deptTeachers = await FacultyMember.find({ 'facultyDepartmentAssignments.departmentIds': t({ $in: access.teachers.depts }) }).distinct('userId');
      scopeOr.push({ role: 'Teacher', $or: [{ departmentId: t({ $in: access.teachers.depts }) }, { _id: t({ $in: deptTeachers }) }] });
    }
  }
  const max = Math.min(Math.max(Number(limit) || 10, 1), 25);
  const fetch = (f) => User.find({ $and: [f, { $or: scopeOr }] })
    .select('name email role rollNumber registrationNo programId sectionId currentSemester status academicStatus departmentId')
    .populate('programId', 'code name').populate('sectionId', 'name').populate('departmentId', 'name')
    .limit(max).lean();
  let users = await fetch(filter);
  let match = 'exact';
  // Nothing exact: names spelled a little differently ("hassan" / "Hassnain") still find the person. Every
  // word must start a word of the name with its first three letters; the results are marked as close matches.
  const nameWords = words.filter((w) => /^[a-z]{3,}$/i.test(w));
  if (!users.length && nameWords.length && nameWords.length === words.length) {
    const close = nameWords.map((w) => ({ name: rx(new RegExp(`\\b${escape(w.slice(0, 3))}`, 'i')) }));
    users = await fetch({ role: t({ $in: roles }), $and: close });
    match = 'close';
  }

  const teacherIds = users.filter((u) => u.role === 'Teacher').map((u) => u._id);
  const fm = teacherIds.length ? await FacultyMember.find({ userId: t({ $in: teacherIds }) }).select('userId facultyId employeeId displayName professional.designation professional.department').lean() : [];
  const fmOf = new Map(fm.map((f) => [str(f.userId), f]));
  // Exact id / name matches first.
  const score = (u) => {
    const f = fmOf.get(str(u._id));
    const ids = [u.rollNumber, u.registrationNo, u.email, f?.facultyId, f?.employeeId].map((x) => str(x).replace(/[\s\-_/]/g, '').toLowerCase());
    if (ids.includes(compact.toLowerCase())) return 0;
    if (u.name.toLowerCase() === core.toLowerCase()) return 1;
    return 2;
  };
  return users.sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name)).map((u) => {
    const f = fmOf.get(str(u._id));
    return u.role === 'Student' ? {
      _id: u._id, role: 'Student', name: u.name, email: u.email, rollNumber: u.rollNumber || u.registrationNo || null,
      program: u.programId?.code || null, section: u.sectionId?.name || null, semester: u.currentSemester || null,
      status: u.academicStatus || u.status, match, reportPage: `/admin/people/report/${u._id}`,
    } : {
      _id: u._id, role: 'Teacher', name: f?.displayName || u.name, email: u.email, facultyId: f?.facultyId || null,
      employeeId: f?.employeeId || null, designation: f?.professional?.designation || null,
      department: u.departmentId?.name || f?.professional?.department || null, status: u.status, match, reportPage: `/admin/people/report/${u._id}`,
    };
  });
}

/* ───────── Full record ───────── */

const FEES = { recorded: false, note: 'Fee records are not stored in Feham yet (there is no fee module), so no fee figures exist for this person.' };

async function studentDossier(user, access) {
  const [program, section, batch, admSession, admission, record, enrolledIds, applications, improvements, history, feedbackGiven] = await Promise.all([
    user.programId ? DegreeProgram.findById(user.programId).select('name code departmentId totalSemesters degreeLevel').lean() : null,
    user.sectionId ? ClassSection.findById(user.sectionId).select('name sectionId shift semesterNumber').lean() : null,
    user.batchId ? AdmissionBatch.findById(user.batchId).select('batchCode season admissionYear expectedGraduationYear').lean() : null,
    user.admissionSessionId ? AcademicSession.findById(user.admissionSessionId).select('name').lean() : null,
    AdmissionApplication.findOne({ studentUserId: user._id }).select('applicationNo phone cnic dateOfBirth gender address fatherName guardianPhone documents previousQualification marksPercent status source createdAt').lean(),
    studentRecord(user._id),
    CourseEnrollment.find({ studentId: user._id, status: 'Enrolled' }).distinct('offeringId'),
    Application.find({ studentId: user._id }).select('applicationNo type subject status office fromDate toDate leaveType createdAt').sort({ createdAt: -1 }).limit(25).lean(),
    ImprovementRequest.find({ studentId: user._id }).select('courseCode courseTitle status attemptNo createdAt').sort({ createdAt: -1 }).limit(15).lean(),
    StudentRecordEvent.find({ studentId: user._id }).select('type remarks source createdAt from to').sort({ createdAt: -1 }).limit(20).lean(),
    CourseFeedback.countDocuments({ studentId: user._id }),
  ]);
  const department = program?.departmentId ? await Department.findById(program.departmentId).select('name facultyId').lean() : null;
  const faculty = department?.facultyId ? await AcademicFaculty.findById(department.facultyId).select('name').lean() : null;

  const live = await CourseOffering.find({ _id: t({ $in: enrolledIds }), status: t({ $in: LIVE }) })
    .populate('catalogCourseId', 'code title').lean();
  const risk = live.length ? await riskFor(live, { studentIds: [user._id] }) : { rows: [] };
  const codeOf = new Map(live.map((o) => [str(o._id), `${o.catalogCourseId?.code || ''} ${o.catalogCourseId?.title || ''}`.trim()]));

  return {
    type: 'Student',
    generatedAt: new Date(),
    account: {
      name: user.name, officialEmail: user.email, personalEmail: user.personalEmail || null, accountStatus: user.status,
      academicStatus: user.academicStatus || null, lastLogin: user.lastLoginAt || null, createdAt: user.createdAt || null,
      graduatedAt: user.graduatedAt || null,
    },
    academic: {
      rollNumber: user.rollNumber || null, registrationNo: user.registrationNo || null,
      program: program ? `${program.code} · ${program.name}` : null, degreeLevel: program?.degreeLevel || null,
      department: department?.name || null, faculty: faculty?.name || null,
      batch: batch?.batchCode || null, admissionTerm: admSession?.name || null, expectedGraduation: batch?.expectedGraduationYear || null,
      section: section?.name || null, shift: section?.shift || null, currentSemester: user.currentSemester || null,
      totalSemesters: program?.totalSemesters || null,
    },
    personal: admission ? {
      applicationNo: admission.applicationNo, phone: admission.phone || null, cnic: admission.cnic || null,
      dateOfBirth: day(admission.dateOfBirth), gender: admission.gender || null, address: admission.address || null,
      fatherName: admission.fatherName || null, guardianPhone: admission.guardianPhone || null, documents: admission.documents?.join(', ') || null,
      previousQualification: admission.previousQualification || null, previousMarksPercent: admission.marksPercent ?? null,
      admissionStatus: admission.status === 'Approved' ? 'Admitted' : admission.status, appliedVia: admission.source, appliedOn: day(admission.createdAt),
    } : null,
    // What the student entered on their own Settings page.
    contact: Object.values(user.contact || {}).some(Boolean) ? {
      phone: user.contact.phone || null, address: user.contact.address || null,
      emergency: [user.contact.emergencyName, user.contact.emergencyRelation, user.contact.emergencyPhone].filter(Boolean).join(' · ') || null,
    } : null,
    performance: record ? {
      cgpa: record.cgpa, latestGpa: record.gpa, attendancePercent: record.attendance.percent, attendanceThreshold: record.attendance.threshold,
      classesHeld: record.attendance.classes, quizAverage: record.quizAverage, assignmentAverage: record.assignmentAverage,
      semesters: record.semesters,
      subjects: record.subjects.map((s) => ({
        code: s.code, subject: s.subject, semester: s.semester, creditHours: s.creditHours, attendance: s.attendance, short: s.short,
        quizAverage: s.quizAverage, assignmentAverage: s.assignmentAverage, examPercent: s.examPercent,
        grade: s.result?.grade || null, gradePoints: s.result?.gradePoints ?? null, passed: s.result ? s.result.passed : null,
      })),
    } : null,
    standing: {
      level: worstLevel(risk.rows),
      courses: risk.rows.map((r) => ({ course: codeOf.get(str(r.offeringId)) || '', level: r.level, attendance: r.attendance.percent, average: r.average, missed: r.coursework.missed, reasons: r.reasons.map((x) => x.text) })),
    },
    applications: applications.map((a) => ({ no: a.applicationNo, type: a.type, subject: a.subject, status: a.status, office: a.office, from: day(a.fromDate), to: day(a.toDate), leaveType: a.leaveType || null, date: day(a.createdAt) })),
    improvements: improvements.map((i) => ({ course: `${i.courseCode || ''} ${i.courseTitle || ''}`.trim(), status: i.status, attempt: i.attemptNo, date: day(i.createdAt) })),
    recordHistory: history.map((h) => ({ type: h.type, remarks: h.remarks || '', source: h.source || '', date: day(h.createdAt) })),
    courseFeedbackGiven: feedbackGiven,
    fees: FEES,
  };
}

async function teacherDossier(user, access) {
  const profile = await FacultyMember.findOne({ userId: user._id }).select(access.salary ? '+salary' : '').lean();
  const since = new Date(Date.now() - 180 * 86400000);
  const [load, limit, attendance, makeups, quizzes, department, faculties, departments] = await Promise.all([
    ta.workloadFor([user._id]),
    ta.limitFor(profile),
    TeacherAttendance.find({ teacherId: user._id, date: t({ $gte: since }) }).select('status').lean(),
    MakeupRequest.find({ teacherId: user._id }).select('requestNo status classesRequired reasonType createdAt').sort({ createdAt: -1 }).limit(10).lean(),
    Quiz.countDocuments({ creatorId: user._id }),
    user.departmentId ? Department.findById(user.departmentId).select('name').lean() : null,
    AcademicFaculty.find({ _id: t({ $in: (profile?.facultyDepartmentAssignments || []).map((a) => a.facultyId) }) }).select('name').lean(),
    Department.find({ _id: t({ $in: (profile?.facultyDepartmentAssignments || []).flatMap((a) => a.departmentIds) }) }).select('name').lean(),
  ]);
  const w = load.get(str(user._id)) || { creditHours: 0, courses: 0, rows: [] };
  const attCounts = attendance.reduce((m, a) => ({ ...m, [a.status]: (m[a.status] || 0) + 1 }), {});
  const p = profile?.personal || {};
  const pro = profile?.professional || {};
  return {
    type: 'Teacher',
    generatedAt: new Date(),
    account: {
      name: profile?.displayName || user.name, officialEmail: user.email, personalEmail: p.personalEmail || user.personalEmail || null,
      accountStatus: user.status, employmentStatus: profile?.status || null, lastLogin: user.lastLoginAt || null, createdAt: user.createdAt || null,
    },
    employment: profile ? {
      facultyId: profile.facultyId, employeeId: profile.employeeId, designation: pro.designation || null, employmentType: pro.empType || null,
      joiningDate: pro.joiningDate || null, experienceYears: pro.experience ?? null, specialization: pro.specialization || null,
      office: pro.office || null, previousUniversity: pro.previousUniversity || null,
      homeDepartment: department?.name || pro.department || null,
      faculties: faculties.map((f) => f.name), departments: departments.map((d) => d.name), specialties: profile.specialties || [],
      salary: access.salary ? (profile.salary ? { basis: profile.salary.basis, amount: profile.salary.amount, currency: profile.salary.currency } : 'Not recorded') : 'Hidden (needs Teacher Management — Manage)',
    } : null,
    personal: profile ? {
      fatherName: p.fatherName || null, gender: p.gender || null, dateOfBirth: p.dob || null, nationality: p.nationality || null,
      cnic: p.cnic || null, mobile: p.mobile || null, altMobile: p.altMobile || null,
      currentAddress: p.currentAddress || null, permanentAddress: p.permanentAddress || null,
    } : null,
    qualifications: (profile?.qualifications || []).map((q) => ({ degree: [q.highest, q.degreeTitle].filter(Boolean).join(' · '), specialization: q.specialization || null, university: q.university || null, year: q.year || null, cgpa: q.cgpa || null, verified: !!q.verified })),
    teaching: {
      creditHours: w.creditHours, limit, courses: w.courses,
      assignments: w.rows.map((r) => ({ code: r.code, title: r.title, program: r.program, section: r.section, term: r.term, role: r.role, creditHours: r.creditHours, merged: r.merged })),
      quizzesCreated: quizzes,
    },
    attendanceLast180Days: attCounts,
    makeupRequests: makeups.map((m) => ({ no: m.requestNo, status: m.status, classes: m.classesRequired, reason: m.reasonType, date: day(m.createdAt) })),
    fees: { recorded: false, note: 'Fees apply to students only.' },
  };
}

/** The complete record of one student or teacher, or null if not found / outside the admin's access. */
async function dossierFor(userId, access) {
  if (!mongoose.isValidObjectId(userId)) return null;
  const user = await User.findById(userId).select('-passwordHash -refreshTokenHash -permissions -enabledSkills -purchasedBooks').lean();
  if (!user || !['Student', 'Teacher'].includes(user.role)) return null;
  if (!(await inScope(user, access))) return null;
  return user.role === 'Student' ? studentDossier(user, access) : teacherDossier(user, access);
}

module.exports = { accessFor, canSearch, searchPeople, dossierFor };
