/**
 * Deep academic integrity test: API CRUD + Mongo relationship checks.
 * Run: node src/scripts/deep-test-academic.js
 */
require('dotenv').config();
const mongoose = require('mongoose');

const API = process.env.API_URL || 'http://localhost:5000/api';
const TEACHER_PASSWORD = `Tt9@${require('crypto').randomBytes(8).toString('hex')}`; // new for every run
const STUDENT_PASSWORD = `St9@${require('crypto').randomBytes(8).toString('hex')}`;
const results = [];
let passed = 0;
let failed = 0;

function ok(name, detail = '') {
  passed += 1;
  results.push({ ok: true, name, detail });
  console.log(`  PASS  ${name}${detail ? ` — ${detail}` : ''}`);
}
function bad(name, detail = '') {
  failed += 1;
  results.push({ ok: false, name, detail });
  console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
}
async function req(method, path, token, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function main() {
  console.log('\n=== FEHAM Academic Deep Test ===\n');
  await mongoose.connect(process.env.MONGODB_URI);

  const AcademicFaculty = require('../models/AcademicFaculty');
  const Department = require('../models/Department');
  const DegreeProgram = require('../models/DegreeProgram');
  const CatalogCourse = require('../models/CatalogCourse');
  const AcademicSession = require('../models/AcademicSession');
  const Semester = require('../models/Semester');
  const ClassSection = require('../models/ClassSection');
  const CourseOffering = require('../models/CourseOffering');
  const CourseAllocation = require('../models/CourseAllocation');
  const CourseEnrollment = require('../models/CourseEnrollment');
  const Course = require('../models/Course');
  const User = require('../models/User');

  // 1) Login
  console.log('1) Auth');
  const login = await req('POST', '/auth/login', null, { email: 'admin@feham.com', password: process.env.ADMIN_PASSWORD || '' });
  if (login.status === 200 && login.data.accessToken) {
    ok('Admin login', `adminType=${login.data.user?.adminType || 'n/a'}`);
  } else {
    bad('Admin login', JSON.stringify(login.data));
    process.exit(1);
  }
  const token = login.data.accessToken;

  const stamp = Date.now().toString().slice(-6);

  // 2) Create hierarchy
  console.log('\n2) Create academic hierarchy');
  const fac = await req('POST', '/academic/faculties', token, {
    name: `Deep Test Faculty ${stamp}`,
    code: `DTF${stamp}`,
    deanName: 'Dean Deep',
    description: 'Deep test faculty',
  });
  fac.status === 201 ? ok('Create faculty', fac.data.item?.facultyId) : bad('Create faculty', JSON.stringify(fac.data));

  const dep = await req('POST', '/academic/departments', token, {
    name: `Deep Test CS ${stamp}`,
    code: `DCS${stamp}`,
    facultyId: fac.data.item._id,
    description: 'Deep test department',
  });
  dep.status === 201 ? ok('Create department', dep.data.item?.departmentId) : bad('Create department', JSON.stringify(dep.data));

  // relation: department.facultyId === faculty
  const depDb = await Department.findById(dep.data.item._id).lean();
  String(depDb.facultyId) === String(fac.data.item._id)
    ? ok('Dept→Faculty ObjectId link')
    : bad('Dept→Faculty ObjectId link');

  const prg = await req('POST', '/academic/programs', token, {
    name: `BS Deep CS ${stamp}`,
    code: `BSD${stamp}`,
    departmentId: dep.data.item._id,
    degreeLevel: 'BS',
    durationYears: 4,
    totalSemesters: 8,
  });
  prg.status === 201 ? ok('Create program', prg.data.item?.programId) : bad('Create program', JSON.stringify(prg.data));

  const prgDb = await DegreeProgram.findById(prg.data.item._id).lean();
  String(prgDb.departmentId) === String(dep.data.item._id)
    ? ok('Program→Department ObjectId link')
    : bad('Program→Department ObjectId link');

  const crs = await req('POST', '/academic/courses', token, {
    code: `DT-${stamp}`,
    title: `Deep Testing Course ${stamp}`,
    shortName: 'DeepTest',
    facultyId: fac.data.item._id,
    departmentId: dep.data.item._id,
    programIds: [prg.data.item._id],
    recommendedSemester: 2,
    creditHours: 3,
    theoryCreditHours: 2,
    labCreditHours: 1,
    courseType: 'Core',
    learningOutcomes: ['CLO1 understand testing', 'CLO2 write tests'],
    prerequisites: [],
    description: 'Catalog course for deep test',
  });
  crs.status === 201 ? ok('Create catalog course', crs.data.item?.courseId) : bad('Create catalog course', JSON.stringify(crs.data));

  const crsDb = await CatalogCourse.findById(crs.data.item._id).lean();
  const courseLinksOk =
    String(crsDb.facultyId) === String(fac.data.item._id)
    && String(crsDb.departmentId) === String(dep.data.item._id)
    && crsDb.programIds.map(String).includes(String(prg.data.item._id))
    && crsDb.learningOutcomes?.length === 2;
  courseLinksOk ? ok('Course→Faculty/Dept/Program + CLOs saved') : bad('Course→Faculty/Dept/Program + CLOs saved', JSON.stringify(crsDb));

  const ses = await req('POST', '/academic/sessions', token, {
    name: `Session ${stamp}`,
    startDate: '2026-09-01',
    endDate: '2027-08-31',
    status: 'Active',
  });
  ses.status === 201 ? ok('Create session', ses.data.item?.sessionId) : bad('Create session', JSON.stringify(ses.data));

  const sem = await req('POST', '/academic/semesters', token, {
    name: `Fall Deep ${stamp}`,
    sessionId: ses.data.item._id,
    semesterNumber: 1,
    startDate: '2026-09-01',
    endDate: '2027-01-15',
    registrationStart: '2026-08-01',
    registrationEnd: '2026-08-31',
    status: 'Active',
  });
  sem.status === 201 ? ok('Create semester', sem.data.item?.semesterId) : bad('Create semester', JSON.stringify(sem.data));

  const semDb = await Semester.findById(sem.data.item._id).lean();
  String(semDb.sessionId) === String(ses.data.item._id)
    ? ok('Semester→Session ObjectId link')
    : bad('Semester→Session ObjectId link');

  const sec = await req('POST', '/academic/sections', token, {
    name: `Z${stamp.slice(-2)}`,
    programId: prg.data.item._id,
    sessionId: ses.data.item._id,
    semesterId: sem.data.item._id,
    maxCapacity: 35,
  });
  sec.status === 201 ? ok('Create section', sec.data.item?.sectionId) : bad('Create section', JSON.stringify(sec.data));

  const secDb = await ClassSection.findById(sec.data.item._id).lean();
  const secOk =
    String(secDb.programId) === String(prg.data.item._id)
    && String(secDb.sessionId) === String(ses.data.item._id)
    && String(secDb.semesterId) === String(sem.data.item._id);
  secOk ? ok('Section→Program/Session/Semester links') : bad('Section→Program/Session/Semester links');

  // 3) Users
  console.log('\n3) Users + permissions');
  const tEmail = `deep.teacher.${stamp}@feham.com`;
  const sEmail = `deep.student.${stamp}@feham.com`;
  const teacher = await req('POST', '/academic/users', token, {
    name: `Deep Teacher ${stamp}`,
    email: tEmail,
    password: TEACHER_PASSWORD,
    role: 'Teacher',
    permissions: ['teacher.dashboard', 'teacher.courses.view', 'teacher.attendance.manage'],
  });
  teacher.status === 201 ? ok('Create teacher user', tEmail) : bad('Create teacher user', JSON.stringify(teacher.data));

  const student = await req('POST', '/academic/users', token, {
    name: `Deep Student ${stamp}`,
    email: sEmail,
    password: STUDENT_PASSWORD,
    role: 'Student',
    programId: prg.data.item._id,
    permissions: ['student.dashboard', 'student.courses.view'],
  });
  student.status === 201 ? ok('Create student user', sEmail) : bad('Create student user', JSON.stringify(student.data));

  const tDb = await User.findById(teacher.data.user._id).select('+passwordHash').lean();
  tDb?.passwordHash && !tDb.passwordHash.includes('Teach')
    ? ok('Teacher password hashed (not plaintext)')
    : bad('Teacher password hashed');

  // 4) Offering + allocation + enrollment
  console.log('\n4) Offering / allocation / enrollment');
  const off = await req('POST', '/academic/offerings', token, {
    catalogCourseId: crs.data.item._id,
    sessionId: ses.data.item._id,
    semesterId: sem.data.item._id,
    programId: prg.data.item._id,
    sectionId: sec.data.item._id,
    teachingType: 'Both',
    status: 'Planned',
  });
  off.status === 201 ? ok('Create offering', off.data.item?.offeringId) : bad('Create offering', JSON.stringify(off.data));

  const alc = await req('POST', '/academic/allocations', token, {
    offeringId: off.data.item._id,
    teacherId: teacher.data.user._id,
    teachingType: 'Both',
    scheduleNote: 'Mon 10:00 Lab-1',
  });
  alc.status === 201 ? ok('Allocate teacher', alc.data.item?.allocationId) : bad('Allocate teacher', JSON.stringify(alc.data));

  const offDb = await CourseOffering.findById(off.data.item._id).lean();
  String(offDb.teacherId) === String(teacher.data.user._id)
    ? ok('Offering.teacherId updated after allocation')
    : bad('Offering.teacherId updated after allocation');

  offDb.lmsCourseId
    ? ok('LMS Course created from allocation', String(offDb.lmsCourseId))
    : bad('LMS Course created from allocation');

  if (offDb.lmsCourseId) {
    const lms = await Course.findById(offDb.lmsCourseId).lean();
    String(lms?.teacherId) === String(teacher.data.user._id)
      ? ok('LMS Course.teacherId matches allocated teacher')
      : bad('LMS Course.teacherId matches allocated teacher');
  }

  const enr = await req('POST', '/academic/enrollments', token, {
    studentId: student.data.user._id,
    offeringId: off.data.item._id,
  });
  enr.status === 201 ? ok('Enroll student', enr.data.item?.enrollmentId) : bad('Enroll student', JSON.stringify(enr.data));

  const enrDb = await CourseEnrollment.findById(enr.data.item._id).lean();
  const enrOk =
    String(enrDb.studentId) === String(student.data.user._id)
    && String(enrDb.offeringId) === String(off.data.item._id)
    && enrDb.status === 'Enrolled';
  enrOk ? ok('Enrollment docs link student+offering') : bad('Enrollment docs link student+offering');

  if (offDb.lmsCourseId) {
    const lms2 = await Course.findById(offDb.lmsCourseId).lean();
    const stu = await User.findById(student.data.user._id).lean();
    const inCourse = (lms2.enrolledStudents || []).map(String).includes(String(student.data.user._id));
    const inUser = (stu.enrolledCourses || []).map(String).includes(String(offDb.lmsCourseId));
    inCourse && inUser
      ? ok('Enrollment synced to LMS Course + User.enrolledCourses')
      : bad('Enrollment synced to LMS Course + User.enrolledCourses', `inCourse=${inCourse} inUser=${inUser}`);
  }

  // duplicate enrollment should fail
  const dup = await req('POST', '/academic/enrollments', token, {
    studentId: student.data.user._id,
    offeringId: off.data.item._id,
  });
  dup.status === 409 ? ok('Duplicate enrollment blocked') : bad('Duplicate enrollment blocked', `status=${dup.status}`);

  // 5) List/populate integrity
  console.log('\n5) List endpoints return populated relations');
  const depList = await req('GET', `/academic/departments?facultyId=${fac.data.item._id}`, token);
  const depRow = (depList.data.items || []).find((d) => d._id === dep.data.item._id);
  depRow?.facultyId?.name
    ? ok('Departments list populates faculty name', depRow.facultyId.name)
    : bad('Departments list populates faculty name');

  const courseList = await req('GET', `/academic/courses?search=DT-${stamp}`, token);
  const cRow = (courseList.data.items || [])[0];
  cRow?.departmentId?.name && cRow?.facultyId?.name
    ? ok('Courses list populates faculty+department')
    : bad('Courses list populates faculty+department', JSON.stringify(cRow));

  const offList = await req('GET', '/academic/offerings', token);
  const oRow = (offList.data.items || []).find((o) => o._id === off.data.item._id);
  oRow?.catalogCourseId?.code && oRow?.teacherId?.name
    ? ok('Offerings list populates course+teacher', `${oRow.catalogCourseId.code} / ${oRow.teacherId.name}`)
    : bad('Offerings list populates course+teacher');

  const enrList = await req('GET', `/academic/enrollments?search=${stamp}`, token);
  const eRow = (enrList.data.items || []).find((e) => e._id === enr.data.item._id);
  eRow?.studentId?.email && eRow?.offeringId?.catalogCourseId?.code
    ? ok('Enrollments list populates student+course')
    : bad('Enrollments list populates student+course');

  // 6) Update persistence
  console.log('\n6) Update + persist');
  const updFac = await req('PATCH', `/academic/faculties/${fac.data.item._id}`, token, {
    deanName: 'Dean Updated',
    description: 'Updated desc',
  });
  const facDb2 = await AcademicFaculty.findById(fac.data.item._id).lean();
  facDb2.deanName === 'Dean Updated' && updFac.status === 200
    ? ok('Faculty update persisted in Mongo')
    : bad('Faculty update persisted in Mongo');

  const updCrs = await req('PATCH', `/academic/courses/${crs.data.item._id}`, token, {
    creditHours: 4,
    title: `Deep Testing Course ${stamp} UPDATED`,
  });
  const crsDb2 = await CatalogCourse.findById(crs.data.item._id).lean();
  crsDb2.creditHours === 4 && crsDb2.title.includes('UPDATED')
    ? ok('Course update persisted in Mongo')
    : bad('Course update persisted in Mongo');

  // 7) Archive safeguards
  console.log('\n7) Delete/archive safeguards');
  const delFac = await req('DELETE', `/academic/faculties/${fac.data.item._id}`, token);
  delFac.data?.archived
    ? ok('Faculty with deps archives instead of hard delete')
    : bad('Faculty with deps archives instead of hard delete', JSON.stringify(delFac.data));

  const delCrs = await req('DELETE', `/academic/courses/${crs.data.item._id}`, token);
  delCrs.data?.archived
    ? ok('Course with offerings archives instead of hard delete')
    : bad('Course with offerings archives instead of hard delete', JSON.stringify(delCrs.data));

  // 8) RBAC
  console.log('\n8) RBAC');
  const tLogin = await req('POST', '/auth/login', null, { email: tEmail, password: TEACHER_PASSWORD });
  const blocked = await req('GET', '/academic/faculties', tLogin.data.accessToken);
  blocked.status === 403
    ? ok('Teacher cannot access academic admin APIs')
    : bad('Teacher cannot access academic admin APIs', `status=${blocked.status}`);

  const inactive = await req('PATCH', `/academic/users/${teacher.data.user._id}`, token, { status: 'Suspended' });
  const tLogin2 = await req('POST', '/auth/login', null, { email: tEmail, password: TEACHER_PASSWORD });
  tLogin2.status === 403
    ? ok('Suspended teacher cannot login')
    : bad('Suspended teacher cannot login', `status=${tLogin2.status}`);
  // restore
  await req('PATCH', `/academic/users/${teacher.data.user._id}`, token, { status: 'Active' });

  // 9) Lookups
  console.log('\n9) Lookups dropdown data');
  const lookups = await req('GET', '/academic/lookups', token);
  const L = lookups.data || {};
  L.faculties?.length && L.departments?.length && L.programs?.length && L.courses?.length
    ? ok('Lookups return faculties/depts/programs/courses', `f=${L.faculties.length} d=${L.departments.length}`)
    : bad('Lookups return faculties/depts/programs/courses');

  // 10) Count collections
  console.log('\n10) Mongo collection counts (non-zero expected)');
  const counts = {
    AcademicFaculty: await AcademicFaculty.countDocuments(),
    Department: await Department.countDocuments(),
    DegreeProgram: await DegreeProgram.countDocuments(),
    CatalogCourse: await CatalogCourse.countDocuments(),
    AcademicSession: await AcademicSession.countDocuments(),
    Semester: await Semester.countDocuments(),
    ClassSection: await ClassSection.countDocuments(),
    CourseOffering: await CourseOffering.countDocuments(),
    CourseAllocation: await CourseAllocation.countDocuments(),
    CourseEnrollment: await CourseEnrollment.countDocuments(),
  };
  Object.entries(counts).forEach(([k, v]) => {
    v > 0 ? ok(`Collection ${k} has docs`, String(v)) : bad(`Collection ${k} has docs`, '0');
  });

  console.log('\n=== SUMMARY ===');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log(failed === 0 ? '\nALL DEEP TESTS PASSED\n' : '\nSOME TESTS FAILED\n');

  await mongoose.disconnect();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
