// University Management System demo data: academic structure, teachers, students, offerings (one merged class),
// allocations, enrollments and coursework. Run `npm run seed:admin` first for the admin accounts.
// Safe to run repeatedly: inserts only what is missing, never overwrites or deletes.
// Usage: npm run seed:ums
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { PASSWORD, summary, upsert, runSeed } = require('./seedUtils');
const { saveUpload } = require('../services/fileStorage');

const User = require('../models/User');
const Course = require('../models/Course');
const Lecture = require('../models/Lecture');
const Attendance = require('../models/Attendance');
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
const Assignment = require('../models/Assignment');
const Submission = require('../models/Submission');
const Announcement = require('../models/Announcement');
const Exam = require('../models/Exam');
const ExamMark = require('../models/ExamMark');
const { publishOfferingResults } = require('../services/results');
const FeeStructure = require('../models/FeeStructure');
const FeeVoucher = require('../models/FeeVoucher');
const FeePayment = require('../models/FeePayment');
const { recordPayment, newVoucherNo } = require('../services/finance');
const Notification = require('../models/Notification');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const ForumThread = require('../models/ForumThread');
const ForumPost = require('../models/ForumPost');
const Application = require('../models/Application');
const AdmissionApplication = require('../models/AdmissionApplication');
const Book = require('../models/Book');
const BookIssue = require('../models/BookIssue');
const StaffMember = require('../models/StaffMember');
const StaffLeave = require('../models/StaffLeave');
const SupportTicket = require('../models/SupportTicket');
const SystemSetting = require('../models/SystemSetting');
const TimetableSlot = require('../models/TimetableSlot');
const { getSettings } = require('../services/settings');

const DAY = 24 * 60 * 60 * 1000;

const TEACHERS = [
  { key: 't1', name: 'Dr. Imran Qureshi', email: 'ums.teacher1@feham.test' },
  { key: 't2', name: 'Ms. Hina Raza', email: 'ums.teacher2@feham.test' },
  { key: 't3', name: 'Mr. Kashif Javed', email: 'ums.teacher3@feham.test' },
];
// section: which class the student belongs to
const STUDENTS = [
  { key: 's1', name: 'Ali Hassan', email: 'ums.student1@feham.test', section: 'cs1a' },
  { key: 's2', name: 'Maryam Siddiqui', email: 'ums.student2@feham.test', section: 'cs1a' },
  { key: 's3', name: 'Zain Abbas', email: 'ums.student3@feham.test', section: 'cs1a' },
  { key: 's4', name: 'Noor Fatima', email: 'ums.student4@feham.test', section: 'cs1b' },
  { key: 's5', name: 'Omar Farooq', email: 'ums.student5@feham.test', section: 'cs1b' },
  { key: 's6', name: 'Iqra Shah', email: 'ums.student6@feham.test', section: 'se1a' },
];

async function people() {
  const hash = await bcrypt.hash(PASSWORD, 12);
  const u = {};
  for (const t of TEACHERS) {
    u[t.key] = await upsert(`teacher ${t.email}`, User, { email: t.email }, { name: t.name, email: t.email, passwordHash: hash, role: 'Teacher', status: 'Active', mustChangePassword: false });
  }
  for (const s of STUDENTS) {
    u[s.key] = await upsert(`student ${s.email}`, User, { email: s.email }, { name: s.name, email: s.email, passwordHash: hash, role: 'Student', status: 'Active', mustChangePassword: false });
  }
  return u;
}

async function structure() {
  const fac = await upsert('faculty Computing', AcademicFaculty, { facultyId: 'FAC-UMS-01' }, { facultyId: 'FAC-UMS-01', name: 'Faculty of Computing', code: 'FOC', deanName: 'Prof. Saima Akhtar' });
  const cs = await upsert('department CS', Department, { departmentId: 'DEP-UMS-CS' }, { departmentId: 'DEP-UMS-CS', name: 'Computer Science', code: 'CS', facultyId: fac._id });
  const se = await upsert('department SE', Department, { departmentId: 'DEP-UMS-SE' }, { departmentId: 'DEP-UMS-SE', name: 'Software Engineering', code: 'SE', facultyId: fac._id });
  const bscs = await upsert('program BSCS', DegreeProgram, { programId: 'PRG-UMS-BSCS' }, { programId: 'PRG-UMS-BSCS', name: 'BS Computer Science', code: 'BSCS', departmentId: cs._id, degreeLevel: 'BS', durationYears: 4, totalSemesters: 8 });
  const bsse = await upsert('program BSSE', DegreeProgram, { programId: 'PRG-UMS-BSSE' }, { programId: 'PRG-UMS-BSSE', name: 'BS Software Engineering', code: 'BSSE', departmentId: se._id, degreeLevel: 'BS', durationYears: 4, totalSemesters: 8 });
  const session = await upsert('session 2026-2027', AcademicSession, { sessionId: 'SES-UMS-2026' }, { sessionId: 'SES-UMS-2026', name: '2026–2027', startDate: new Date('2026-09-01'), endDate: new Date('2027-06-30'), status: 'Active' });
  const fall = await upsert('semester Fall 2026', Semester, { semesterId: 'SEM-UMS-F26' }, { semesterId: 'SEM-UMS-F26', name: 'Fall 2026', sessionId: session._id, semesterNumber: 1, startDate: new Date('2026-09-01'), endDate: new Date('2027-01-31'), status: 'Active' });
  const sec = async (id, name, prog) => upsert(`section ${name}`, ClassSection, { sectionId: id }, { sectionId: id, name, programId: prog._id, sessionId: session._id, semesterId: fall._id, maxCapacity: 50 });
  const sections = { cs1a: await sec('SEC-UMS-CS1A', 'BSCS-1A', bscs), cs1b: await sec('SEC-UMS-CS1B', 'BSCS-1B', bscs), se1a: await sec('SEC-UMS-SE1A', 'BSSE-1A', bsse) };
  const course = async (id, code, title, dept, programs, credits) => upsert(`catalog ${code}`, CatalogCourse, { courseId: id }, {
    courseId: id, code, title, facultyId: fac._id, departmentId: dept._id, programIds: programs.map((p) => p._id), creditHours: credits, theoryCreditHours: credits, recommendedSemester: 1,
  });
  const catalog = {
    pf: await course('CRS-UMS-CS101', 'CS101', 'Programming Fundamentals', cs, [bscs], 4),
    dm: await course('CRS-UMS-CS102', 'CS102', 'Discrete Structures', cs, [bscs], 3),
    eng: await course('CRS-UMS-GE101', 'GE101', 'English Composition', cs, [bscs, bsse], 3),
  };
  return { fac, cs, se, bscs, bsse, session, fall, sections, catalog };
}

// One offering per (course, sections, teacher), with its LMS course and an active allocation.
async function offering(id, s, cat, sectionKeys, teacher, note) {
  const title = `${cat.code} ${cat.title}`;
  const lms = await upsert(`LMS course ${title}`, Course, { title, teacherId: teacher._id }, { title, description: `Offering ${id} · ${note}`, teacherId: teacher._id });
  await User.updateOne({ _id: teacher._id }, { $addToSet: { teachingCourses: lms._id } });
  const sectionIds = sectionKeys.map((k) => s.sections[k]._id);
  const off = await upsert(`offering ${id}`, CourseOffering, { offeringId: id }, {
    offeringId: id, catalogCourseId: cat._id, sessionId: s.session._id, semesterId: s.fall._id, programId: s.sections[sectionKeys[0]].programId,
    sectionId: sectionIds[0], sectionIds, teacherId: teacher._id, lmsCourseId: lms._id, status: 'Active', scheduleNote: note,
  });
  await upsert(`allocation ${id}`, CourseAllocation, { allocationId: `ALC-${id}` }, {
    allocationId: `ALC-${id}`, offeringId: off._id, teacherId: teacher._id, sessionId: s.session._id, semesterId: s.fall._id,
    programId: off.programId, sectionId: off.sectionId, status: 'Active', scheduleNote: note,
  });
  return { off, lms };
}

async function enrol(s, o, student, sectionKey, admin) {
  const id = `ENR-${o.off.offeringId}-${student.email.split('@')[0].replace(/\W/g, '')}`;
  await upsert(`enrollment ${student.name} → ${o.off.offeringId}`, CourseEnrollment, { enrollmentId: id }, {
    enrollmentId: id, studentId: student._id, offeringId: o.off._id, sessionId: s.session._id, semesterId: s.fall._id,
    programId: s.sections[sectionKey].programId, sectionId: s.sections[sectionKey]._id, status: 'Enrolled', enrolledBy: admin?._id,
  });
  await Course.updateOne({ _id: o.lms._id }, { $addToSet: { enrolledStudents: student._id } });
  await User.updateOne({ _id: student._id }, { $addToSet: { enrolledCourses: o.lms._id } });
}

async function coursework(o, teacher, studentsInClass) {
  const lms = o.lms;
  // Material: a small notes file stored like a real upload.
  if (!(await Lecture.exists({ courseId: lms._id, title: 'Week 1 notes' }))) {
    const text = `Week 1 notes — ${lms.title}\n\n1. Course outline\n2. Assessment policy\n3. Reading list\n`;
    const file = await saveUpload('materials', { originalname: 'week1-notes.txt', mimetype: 'text/plain', size: Buffer.byteLength(text), buffer: Buffer.from(text) });
    const lec = await Lecture.create({ courseId: lms._id, title: 'Week 1 notes', type: 'upload', category: 'material', file, richTextBody: 'Read before the first lab.' });
    await Course.updateOne({ _id: lms._id }, { $push: { lectures: lec._id } });
    summary.push({ item: `material ${lms.title}`, status: 'created' });
  } else summary.push({ item: `material ${lms.title}`, status: 'already existed' });

  await upsert(`assignment 1 ${lms.title}`, Assignment, { courseId: lms._id, title: 'Assignment 1' }, {
    courseId: lms._id, title: 'Assignment 1', description: 'Solve the problems in the attached sheet and upload a PDF.', dueAt: new Date(Date.now() + 7 * DAY), totalMarks: 10, allowLate: true, createdBy: teacher._id,
  });
  const a0 = await upsert(`assignment 0 ${lms.title}`, Assignment, { courseId: lms._id, title: 'Warm-up exercise' }, {
    courseId: lms._id, title: 'Warm-up exercise', description: 'Short warm-up.', dueAt: new Date(Date.now() - 3 * DAY), totalMarks: 5, allowLate: false, createdBy: teacher._id,
  });
  // First student: warm-up graded; second: warm-up submitted (waiting for grading).
  const [first, second] = studentsInClass;
  if (first) {
    await upsert(`submission ${first.name} warm-up`, Submission, { assignmentId: a0._id, studentId: first._id }, {
      assignmentId: a0._id, courseId: lms._id, studentId: first._id, text: 'My warm-up answers.', submittedAt: new Date(Date.now() - 4 * DAY),
      status: 'Graded', marks: 4, feedback: 'Well done.', gradedAt: new Date(Date.now() - 2 * DAY), gradedBy: teacher._id,
    });
  }
  if (second) {
    await upsert(`submission ${second.name} warm-up`, Submission, { assignmentId: a0._id, studentId: second._id }, {
      assignmentId: a0._id, courseId: lms._id, studentId: second._id, text: 'Submitted on time.', submittedAt: new Date(Date.now() - 4 * DAY),
    });
  }

  await upsert(`announcement ${lms.title}`, Announcement, { scope: 'course', courseId: lms._id, title: 'Welcome to the course' }, {
    scope: 'course', courseId: lms._id, title: 'Welcome to the course', body: 'Materials and Assignment 1 are up. Labs start next week.', pinned: true, authorId: teacher._id, authorName: teacher.name,
  });

  // Four past sessions; the last student in the class misses most of them (shortage demo).
  const ids = studentsInClass.map((s) => s._id);
  for (let i = 0; i < 4; i += 1) {
    const date = new Date(Date.UTC(2026, 10, 2 + i * 7, 4, 30));
    const present = ids.filter((_, j) => !(j === ids.length - 1 && i > 0)).map((studentId) => ({ studentId, checkedInAt: new Date(date.getTime() + 5 * 60000) }));
    await upsert(`attendance ${lms.title} #${i + 1}`, Attendance, { courseId: lms._id, date }, {
      courseId: lms._id, date, sessionCode: '0000', sessionOpenedAt: date, sessionExpiresAt: new Date(date.getTime() + 15 * 60000), geoFence: { enabled: false }, presentStudents: present,
    });
  }
}

/* ───────── Phase 3: examination ───────── */

// Deterministic marks so every run (and every demo) gives the same results.
const SCORES = [0.92, 0.78, 0.55, 0.84, 0.66, 0.71];
const scoreFor = (student, exam, bump = 0) => {
  const i = STUDENTS.findIndex((x) => x.email === student.email);
  return Math.min(exam.totalMarks, Math.round(exam.totalMarks * Math.min(1, SCORES[i] + bump) * 2) / 2);
};

async function exam(o, spec, students, admin) {
  const off = o.off;
  const startsAt = spec.startsAt;
  const e = await upsert(`exam ${off.offeringId} ${spec.title}`, Exam, { offeringId: off._id, title: spec.title }, {
    offeringId: off._id, semesterId: off.semesterId, type: spec.type, title: spec.title, startsAt, durationMinutes: spec.durationMinutes,
    endsAt: new Date(startsAt.getTime() + spec.durationMinutes * 60000), room: spec.room, totalMarks: spec.totalMarks, weightage: spec.weightage,
    marksStatus: spec.status, createdBy: admin?._id,
    ...(spec.status !== 'Draft' ? { submittedAt: new Date(startsAt.getTime() + 3 * DAY), submittedBy: off.teacherId } : {}),
    ...(spec.status === 'Published' ? { publishedAt: new Date(startsAt.getTime() + 5 * DAY), publishedBy: admin?._id } : {}),
  });
  const entered = spec.enter === undefined ? students : students.slice(0, spec.enter);
  for (const st of entered) {
    const absent = spec.absent === st.email;
    await ExamMark.findOneAndUpdate(
      { examId: e._id, studentId: st._id },
      { $setOnInsert: { offeringId: off._id, marks: absent ? null : scoreFor(st, e, spec.bump || 0), absent, enteredBy: off.teacherId } },
      { upsert: true },
    );
  }
  return e;
}

const at = (days, hour) => { const d = new Date(Date.now() + days * DAY); d.setHours(hour, 0, 0, 0); return d; };

async function examinations(s, u, offs, by, admin) {
  // Previous semester with published results, so students have a CGPA history.
  const pastSession = await upsert('session 2025-2026', AcademicSession, { sessionId: 'SES-UMS-2025' }, { sessionId: 'SES-UMS-2025', name: '2025–2026', startDate: new Date('2025-09-01'), endDate: new Date('2026-06-30'), status: 'Completed' });
  const spring = await upsert('semester Spring 2026', Semester, { semesterId: 'SEM-UMS-S26' }, { semesterId: 'SEM-UMS-S26', name: 'Spring 2026', sessionId: pastSession._id, semesterNumber: 2, startDate: new Date('2026-02-01'), endDate: new Date('2026-06-15'), status: 'Completed' });
  const pastCourse = async (id, code, title) => upsert(`catalog ${code}`, CatalogCourse, { courseId: id }, { courseId: id, code, title, facultyId: s.fac._id, departmentId: s.cs._id, programIds: [s.bscs._id], creditHours: 3, theoryCreditHours: 3, recommendedSemester: 1 });
  const ict = await pastCourse('CRS-UMS-CS100', 'CS100', 'Introduction to Computing');
  const calc = await pastCourse('CRS-UMS-MT101', 'MT101', 'Calculus I');
  const sp = { ...s, session: pastSession, fall: spring };
  const csStudents = [...by('cs1a'), ...by('cs1b')];
  for (const [id, cat, teacher, bump] of [['OFF-UMS-S26-CS100', ict, u.t1, 0.03], ['OFF-UMS-S26-MT101', calc, u.t3, -0.08]]) {
    const o = await offering(id, sp, cat, ['cs1a', 'cs1b'], teacher, 'Spring 2026 · completed');
    await CourseOffering.updateOne({ _id: o.off._id }, { $set: { status: 'Completed', semesterId: spring._id, sessionId: pastSession._id } });
    o.off.semesterId = spring._id;
    for (const st of csStudents) await enrol(sp, o, st, STUDENTS.find((x) => x.email === st.email).section, admin);
    const base = id.endsWith('CS100') ? new Date('2026-04-06T04:00:00Z') : new Date('2026-04-08T04:00:00Z');
    await exam(o, { type: 'Midterm', title: 'Midterm', startsAt: base, durationMinutes: 90, room: 'Hall A', totalMarks: 50, weightage: 40, status: 'Published', bump }, csStudents, admin);
    await exam(o, { type: 'Final', title: 'Final', startsAt: new Date(base.getTime() + 60 * DAY), durationMinutes: 180, room: 'Hall A', totalMarks: 100, weightage: 60, status: 'Published', bump }, csStudents, admin);
    const r = await publishOfferingResults(o.off._id, admin?._id);
    summary.push({ item: `results ${id}`, status: `published for ${r.published}` });
  }

  // Fall 2026: every stage of the marks workflow.
  const { pf, dm, eng } = offs;
  await exam(pf, { type: 'Midterm', title: 'Midterm', startsAt: at(-21, 9), durationMinutes: 90, room: 'Hall A', totalMarks: 50, weightage: 30, status: 'Published' }, by('cs1a'), admin);
  await exam(pf, { type: 'Sessional', title: 'Sessional work', startsAt: at(-7, 9), durationMinutes: 60, room: 'Lab 2', totalMarks: 20, weightage: 20, status: 'Submitted' }, by('cs1a'), admin);
  await exam(pf, { type: 'Final', title: 'Final', startsAt: at(20, 9), durationMinutes: 180, room: 'Hall A', totalMarks: 100, weightage: 50, status: 'Draft', enter: 0 }, by('cs1a'), admin);
  const dmStudents = [...by('cs1a'), ...by('cs1b')];
  await exam(dm, { type: 'Midterm', title: 'Midterm', startsAt: at(-20, 13), durationMinutes: 90, room: 'Room 101', totalMarks: 50, weightage: 40, status: 'Draft', enter: 3 }, dmStudents, admin);
  await exam(dm, { type: 'Final', title: 'Final', startsAt: at(22, 13), durationMinutes: 180, room: 'Room 101', totalMarks: 100, weightage: 60, status: 'Draft', enter: 0 }, dmStudents, admin);
  const engStudents = [...by('cs1a'), ...by('se1a')];
  await exam(eng, { type: 'Midterm', title: 'Midterm', startsAt: at(-19, 9), durationMinutes: 90, room: 'Hall B', totalMarks: 50, weightage: 40, status: 'Submitted', absent: 'ums.student6@feham.test' }, engStudents, admin);
  await exam(eng, { type: 'Final', title: 'Final', startsAt: at(24, 9), durationMinutes: 180, room: 'Hall B', totalMarks: 100, weightage: 60, status: 'Draft', enter: 0 }, engStudents, admin);
}

// Fee structures for semester 1 of both programs and a Fall 2026 voucher for every student,
// in different states: paid, part paid, overdue (fine running), overdue and part paid, not yet due.
const FEE_PLAN = {
  'ums.student1@feham.test': { due: 10, pay: [{ part: 1, method: 'Bank', reference: 'HBL deposit 55102' }] },
  'ums.student2@feham.test': { due: 10, pay: [{ part: 0.5, method: 'Cash', reference: 'Counter receipt' }] },
  'ums.student3@feham.test': { due: -12, pay: [] },
  'ums.student4@feham.test': { due: 10, pay: [] },
  'ums.student5@feham.test': { due: -5, pay: [{ part: 0.4, method: 'Cheque', reference: 'Cheque 004417' }] },
  'ums.student6@feham.test': { due: 10, pay: [{ part: 1, method: 'Online', reference: 'Demo online payment' }] },
};

async function finance(s, u) {
  const accounts = await User.findOne({ email: 'accounts@feham.com' }).select('_id').lean();
  const structureFor = (prog, code, items) => upsert(`fee structure ${code} sem 1`, FeeStructure, { programId: prog._id, semesterNumber: 1, sessionId: s.session._id, status: 'Active' }, {
    title: `${code} Semester 1 (2026 intake)`, programId: prog._id, semesterNumber: 1, sessionId: s.session._id, items, total: items.reduce((n, i) => n + i.amount, 0),
    dueDays: 14, lateFinePerDay: 100, maxFine: 3000, status: 'Active', createdBy: accounts?._id,
  });
  const fs = {
    cs1a: await structureFor(s.bscs, 'BSCS', [{ head: 'Tuition fee', amount: 85000 }, { head: 'Admission fee', amount: 15000 }, { head: 'Library & lab fund', amount: 6000 }, { head: 'Examination fee', amount: 4000 }]),
    se1a: await structureFor(s.bsse, 'BSSE', [{ head: 'Tuition fee', amount: 80000 }, { head: 'Admission fee', amount: 15000 }, { head: 'Library & lab fund', amount: 5000 }, { head: 'Examination fee', amount: 4000 }]),
  };
  fs.cs1b = fs.cs1a;
  for (const st of STUDENTS) {
    const student = u[st.key];
    const plan = FEE_PLAN[st.email];
    const f = fs[st.section];
    const due = new Date(Date.now() + plan.due * DAY);
    const v = await upsert(`fee voucher ${st.email}`, FeeVoucher, { studentId: student._id, feeStructureId: f._id, semesterId: s.fall._id }, {
      voucherNo: newVoucherNo(), studentId: student._id, feeStructureId: f._id, programId: f.programId, semesterId: s.fall._id,
      title: `${f.title} · Fall 2026`, items: f.items, amount: f.total, discount: st.key === 's4' ? 10000 : 0,
      remarks: st.key === 's4' ? 'Merit scholarship 10,000' : '', lateFinePerDay: f.lateFinePerDay, maxFine: f.maxFine,
      issueDate: new Date(due.getTime() - 14 * DAY), dueDate: due, issuedBy: accounts?._id,
    });
    if (!plan.pay.length || (await FeePayment.exists({ voucherId: v._id }))) continue;
    for (const p of plan.pay) {
      const amount = Math.round((v.amount - v.discount) * p.part);
      await recordPayment(v._id, { amount, method: p.method, reference: p.reference, receivedBy: p.method === 'Online' ? null : accounts?._id, ...(p.method === 'Online' ? { onlineSessionId: `seed_${v.voucherNo}` } : {}) });
    }
    summary.push({ item: `fee payments ${st.email}`, status: 'recorded' });
  }
}

// Announcements, messages, a forum discussion and applications in every state.
async function communication(s, u, offs, admin) {
  const staff = Object.fromEntries(await Promise.all(['exams', 'studentaffairs', 'accounts', 'academic'].map(async (k) => [k, await User.findOne({ email: `${k}@feham.com` }).select('_id name').lean()])));
  const superAdmin = admin ? await User.findById(admin._id).select('_id name').lean() : null;
  const ann = (key, doc) => upsert(`announcement ${key}`, Announcement, { title: doc.title, scope: doc.scope }, doc);
  if (superAdmin) {
    await ann('university', { scope: 'university', audience: 'all', pinned: true, title: 'Welcome to Fall 2026', body: 'Classes started on 1 September. Check your timetable, fee voucher and course pages on Feham.', authorId: superAdmin._id, authorName: superAdmin.name });
    await ann('university students', { scope: 'university', audience: 'students', title: 'Library hours extended for exams', body: 'The central library stays open until 10 pm from 1 to 31 January.', authorId: superAdmin._id, authorName: superAdmin.name });
  }
  if (staff.academic) await ann('department CS', { scope: 'department', departmentId: s.cs._id, audience: 'all', title: 'CS department seminar on AI safety', body: 'Friday 3 pm in Hall A. All CS students and faculty are invited.', authorId: staff.academic._id, authorName: staff.academic.name });
  if (staff.exams) await ann('office Examination', { scope: 'office', office: 'Examination', audience: 'students', title: 'Final exam date sheet published', body: 'Finals begin in the first week of January. See Exams & Results for your personal schedule.', authorId: staff.exams._id, authorName: staff.exams.name });

  // Direct thread: student1 ↔ their CS101 teacher.
  const thread = async (key, conv, messages) => {
    const c = await upsert(`conversation ${key}`, Conversation, { subject: conv.subject, createdBy: conv.createdBy }, { ...conv, lastMessageAt: new Date() });
    if (await Message.exists({ conversationId: c._id })) return;
    let last;
    for (const m of messages) last = await Message.create({ conversationId: c._id, ...m });
    await Conversation.updateOne({ _id: c._id }, { $set: { lastMessage: last.body.slice(0, 200), lastMessageAt: last.createdAt, lastSenderId: last.senderId, lastFromOffice: !!last.asOffice } });
  };
  await thread('s1-t1', { kind: 'direct', participants: [u.s1._id, u.t1._id], subject: 'Lab 2 assignment', createdBy: u.s1._id }, [
    { senderId: u.s1._id, senderName: u.s1.name, senderRole: 'Student', body: 'Sir, can we use Python instead of C++ for the lab task?' },
    { senderId: u.t1._id, senderName: u.t1.name, senderRole: 'Teacher', body: 'For this lab please use C++. You can use Python for the project.' },
  ]);
  if (staff.accounts) {
    await thread('s2-accounts', { kind: 'office', office: 'Accounts', participants: [u.s2._id], subject: 'Installment for the remaining fee', createdBy: u.s2._id }, [
      { senderId: u.s2._id, senderName: u.s2.name, senderRole: 'Student', body: 'I have paid half of my fee. Can I pay the rest next month?' },
      { senderId: staff.accounts._id, senderName: staff.accounts.name, senderRole: 'Admin', asOffice: 'Accounts', body: 'Yes. Please pay the balance before the due date shown on your voucher to avoid the late fine.' },
    ]);
  }
  await thread('s5-studentaffairs', { kind: 'office', office: 'Student Affairs', participants: [u.s5._id], subject: 'Hostel room change', createdBy: u.s5._id }, [
    { senderId: u.s5._id, senderName: u.s5.name, senderRole: 'Student', body: 'Who do I contact about changing my hostel room?' },
  ]);

  // Forum discussion in CS101-A.
  const ft = await upsert('forum thread CS101-A', ForumThread, { courseId: offs.pf.lms._id, title: 'Pointers vs references' }, {
    courseId: offs.pf.lms._id, authorId: u.s2._id, authorName: u.s2.name, authorRole: 'Student', title: 'Pointers vs references', body: 'When should we use a reference instead of a pointer?', pinned: true,
  });
  if (!(await ForumPost.exists({ threadId: ft._id }))) {
    await ForumPost.create({ threadId: ft._id, courseId: ft.courseId, authorId: u.s3._id, authorName: u.s3.name, authorRole: 'Student', body: 'I think references cannot be null, so they are safer.' });
    await ForumPost.create({ threadId: ft._id, courseId: ft.courseId, authorId: u.t1._id, authorName: u.t1.name, authorRole: 'Teacher', body: 'Right. Use a reference when the object must exist; use a pointer when "no object" is a valid case or you need to re-point it.' });
    await ForumThread.updateOne({ _id: ft._id }, { $set: { replyCount: 2, lastActivityAt: new Date() } });
  }

  // Applications.
  const app = (no, doc) => upsert(`application ${no}`, Application, { applicationNo: no }, { applicationNo: no, ...doc });
  const sa = staff.studentaffairs;
  await app('APP-DEMO-001', { studentId: u.s1._id, type: 'Leave', office: 'Student Affairs', subject: 'Medical leave', details: 'I had fever and could not attend classes.', fromDate: new Date(Date.now() - 10 * DAY), toDate: new Date(Date.now() - 8 * DAY), status: 'Approved', remarks: 'Approved. Please share notes with your teachers.', decidedBy: sa?._id, decidedAt: new Date(),
    history: [{ status: 'Submitted', office: 'Student Affairs', by: u.s1._id, byName: u.s1.name }, { status: 'Approved', office: 'Student Affairs', remarks: 'Approved. Please share notes with your teachers.', by: sa?._id, byName: sa?.name || 'Student Affairs' }] });
  await app('APP-DEMO-002', { studentId: u.s2._id, type: 'Certificate', certificateType: 'Enrollment', office: 'Student Affairs', subject: 'Enrollment certificate for a scholarship', details: 'Needed for the provincial merit scholarship.', status: 'InReview',
    history: [{ status: 'Submitted', office: 'Student Affairs', by: u.s2._id, byName: u.s2.name }, { status: 'InReview', office: 'Student Affairs', by: sa?._id, byName: sa?.name || 'Student Affairs' }] });
  await app('APP-DEMO-003', { studentId: u.s3._id, type: 'Complaint', office: 'IT', subject: 'Wi-Fi not working in Lab 2', details: 'The Wi-Fi in Lab 2 has been down for a week.', history: [{ status: 'Submitted', office: 'IT', by: u.s3._id, byName: u.s3.name }] });
  await app('APP-DEMO-004', { studentId: u.s1._id, type: 'Certificate', certificateType: 'Transcript', office: 'Examination', subject: 'Transcript for internship', details: 'Please issue an official transcript.', history: [{ status: 'Submitted', office: 'Examination', by: u.s1._id, byName: u.s1.name }] });
  await app('APP-DEMO-005', { studentId: u.s4._id, type: 'General', office: 'Accounts', subject: 'Scholarship adjustment', details: 'Please confirm my merit scholarship on the voucher.', status: 'Rejected', remarks: 'The scholarship is already applied on your voucher.', decidedBy: staff.accounts?._id, decidedAt: new Date(),
    history: [{ status: 'Submitted', office: 'Accounts', by: u.s4._id, byName: u.s4.name }, { status: 'Rejected', office: 'Accounts', remarks: 'The scholarship is already applied on your voucher.', by: staff.accounts?._id, byName: staff.accounts?.name || 'Accounts' }] });

  // A few unread bell items so the demo shows them.
  const note = (userId, title, body, link, type) => upsert(`notification ${title}`, Notification, { userId, title }, { userId, title, body, link, type });
  await note(u.s1._id, 'Your application APP-DEMO-001 approved', 'Approved. Please share notes with your teachers.', '/student/applications', 'application');
  await note(u.s1._id, `New message from ${u.t1.name}`, 'Lab 2 assignment: For this lab please use C++.', '/messages', 'message');
  await note(u.s1._id, 'University: Welcome to Fall 2026', 'Classes started on 1 September.', '/announcements', 'announcement');
  await note(u.t1._id, 'New discussion in CS101 Programming Fundamentals', 'Pointers vs references', `/courses/${offs.pf.lms._id}?tab=forum`, 'forum');
}

// Admission, library, HR, IT and the academic calendar.
async function offices(s, u) {
  const settings = await getSettings();
  if (!settings.academicCalendar?.length) {
    await SystemSetting.updateOne({ key: 'global' }, { $set: { academicCalendar: [
      { title: 'Fall 2026 classes begin', type: 'Semester', startDate: new Date('2026-09-01') },
      { title: 'Midterm examinations', type: 'Exam', startDate: new Date('2026-10-26'), endDate: new Date('2026-10-31') },
      { title: 'Course withdrawal deadline', type: 'Deadline', startDate: new Date('2026-11-20') },
      { title: 'Winter break', type: 'Holiday', startDate: new Date('2026-12-24'), endDate: new Date('2027-01-02') },
      { title: 'Final examinations', type: 'Exam', startDate: new Date('2027-01-04'), endDate: new Date('2027-01-15') },
      { title: 'Spring 2027 classes begin', type: 'Semester', startDate: new Date('2027-02-01') },
    ] } });
    summary.push({ item: 'academic calendar', status: 'created' });
  } else summary.push({ item: 'academic calendar', status: 'already existed' });

  // Admission applications at each stage.
  const adm = (no, doc) => upsert(`admission ${no}`, AdmissionApplication, { applicationNo: no }, { applicationNo: no, source: 'online', ...doc });
  await adm('ADM-DEMO-001', { name: 'Hamza Tariq', email: 'hamza.applicant@feham.test', phone: '0301-1234567', programId: s.bscs._id, sessionId: s.session._id, previousQualification: 'FSc Pre-Engineering', marksPercent: 86 });
  await adm('ADM-DEMO-002', { name: 'Ayesha Noor', email: 'ayesha.applicant@feham.test', phone: '0302-7654321', programId: s.bsse._id, sessionId: s.session._id, previousQualification: 'ICS', marksPercent: 79, status: 'UnderReview' });
  await adm('ADM-DEMO-003', { name: 'Bilal Ahmed', email: 'bilal.applicant@feham.test', programId: s.bscs._id, sessionId: s.session._id, previousQualification: 'FA', marksPercent: 48, status: 'Rejected', remarks: 'Does not meet the 50% FSc/ICS requirement for BSCS.', source: 'office' });
  await adm('ADM-DEMO-004', { name: 'Sana Iqbal', email: 'sana.applicant@feham.test', programId: s.bscs._id, sessionId: s.session._id, previousQualification: 'FSc Pre-Engineering', marksPercent: 91 });

  // Library catalogue and loans.
  const book = (acc, doc) => upsert(`book ${acc}`, Book, { accessionNo: acc }, { accessionNo: acc, available: doc.copies, ...doc });
  const books = {
    clrs: await book('LIB-0001', { title: 'Introduction to Algorithms', author: 'Cormen, Leiserson, Rivest, Stein', publisher: 'MIT Press', year: 2022, category: 'Computing', shelf: 'C-12', copies: 3, isbn: '9780262046305' }),
    cpp: await book('LIB-0002', { title: 'C++ Primer', author: 'Lippman, Lajoie, Moo', publisher: 'Addison-Wesley', year: 2012, category: 'Computing', shelf: 'C-04', copies: 2 }),
    dm: await book('LIB-0003', { title: 'Discrete Mathematics and Its Applications', author: 'Kenneth Rosen', publisher: 'McGraw-Hill', year: 2018, category: 'Mathematics', shelf: 'M-02', copies: 2 }),
    eng: await book('LIB-0004', { title: 'Writing Academic English', author: 'Oshima, Hogue', publisher: 'Pearson', year: 2006, category: 'Languages', shelf: 'L-01', copies: 4 }),
    se: await book('LIB-0005', { title: 'Software Engineering', author: 'Ian Sommerville', publisher: 'Pearson', year: 2015, category: 'Computing', shelf: 'C-20', copies: 1 }),
    ai: await book('LIB-0006', { title: 'Artificial Intelligence: A Modern Approach', author: 'Russell, Norvig', publisher: 'Pearson', year: 2020, category: 'Computing', shelf: 'C-15', copies: 2 }),
  };
  const libStaff = await User.findOne({ email: 'library@feham.com' }).select('_id').lean();
  const loan = async (label, bookDoc, user, issuedDaysAgo, dueInDays, returned) => {
    if (await BookIssue.exists({ bookId: bookDoc._id, userId: user._id })) { summary.push({ item: `loan ${label}`, status: 'already existed' }); return; }
    const issuedAt = new Date(Date.now() - issuedDaysAgo * DAY);
    const dueAt = new Date(Date.now() + dueInDays * DAY);
    const doc = { bookId: bookDoc._id, userId: user._id, issuedAt, dueAt, finePerDay: settings.libraryFinePerDay || 20, issuedBy: libStaff?._id };
    if (returned) {
      const late = Math.max(0, Math.floor((returned.at - dueAt) / DAY));
      Object.assign(doc, { status: 'Returned', returnedAt: returned.at, fine: late * doc.finePerDay, fineStatus: late ? returned.fineStatus : 'None' });
    } else await Book.updateOne({ _id: bookDoc._id, available: mongoose.trusted({ $gt: 0 }) }, { $inc: { available: -1 } });
    await BookIssue.create(doc);
    summary.push({ item: `loan ${label}`, status: 'created' });
  };
  await loan('student1 CLRS (on loan)', books.clrs, u.s1, 5, 9);
  await loan('student3 C++ Primer (overdue)', books.cpp, u.s3, 20, -6);
  await loan('student5 Rosen (returned late, fine unpaid)', books.dm, u.s5, 30, -16, { at: new Date(Date.now() - 12 * DAY), fineStatus: 'Unpaid' });
  await loan('student2 Writing Academic English (returned)', books.eng, u.s2, 25, -11, { at: new Date(Date.now() - 12 * DAY), fineStatus: 'None' });
  await loan('teacher1 AIMA (on loan)', books.ai, u.t1, 3, 25);

  // Keep availability consistent with the open loans (also repairs data from older seed runs).
  for (const b of Object.values(books)) {
    const out = await BookIssue.countDocuments({ bookId: b._id, status: 'Issued' });
    await Book.updateOne({ _id: b._id }, { $set: { available: Math.max(0, b.copies - out) } });
  }

  // HR staff records (teachers linked to their accounts) and leave.
  const staff = async (key, doc) => {
    const existing = await StaffMember.findOne({ email: doc.email }).lean();
    if (existing) { summary.push({ item: `staff ${key}`, status: 'already existed' }); return existing; }
    const n = await StaffMember.countDocuments();
    const user = await User.findOne({ email: doc.email }).select('_id').lean();
    const created = await StaffMember.create({ staffId: `STF-${String(n + 1).padStart(3, '0')}`, userId: user?._id || null, ...doc });
    summary.push({ item: `staff ${key}`, status: 'created' });
    return created;
  };
  const st1 = await staff('teacher1', { name: u.t1.name, email: u.t1.email, designation: 'Assistant Professor', category: 'Teaching', departmentId: s.cs._id, employmentType: 'Permanent', joiningDate: new Date('2019-08-15'), basicPay: 180000, annualLeaveDays: 20 });
  await staff('teacher2', { name: u.t2.name, email: u.t2.email, designation: 'Lecturer', category: 'Teaching', departmentId: s.cs._id, employmentType: 'Permanent', joiningDate: new Date('2021-02-01'), basicPay: 120000 });
  await staff('teacher3', { name: u.t3.name, email: u.t3.email, designation: 'Lecturer', category: 'Teaching', departmentId: s.cs._id, employmentType: 'Visiting', joiningDate: new Date('2024-09-01'), basicPay: 60000 });
  await staff('accountant', { name: 'Mr. Naveed Akhtar', email: 'naveed.akhtar@feham.test', designation: 'Accountant', category: 'Administrative', office: 'Accounts', employmentType: 'Permanent', joiningDate: new Date('2017-03-01') });
  await staff('librarian', { name: 'Ms. Rabia Khan', email: 'rabia.khan@feham.test', designation: 'Librarian', category: 'Non-teaching', office: 'Library', employmentType: 'Permanent', joiningDate: new Date('2016-07-10') });
  await staff('lab', { name: 'Mr. Usman Ghani', email: 'usman.ghani@feham.test', designation: 'Lab Engineer', category: 'Non-teaching', departmentId: s.cs._id, employmentType: 'Contract', joiningDate: new Date('2023-01-15'), status: 'On Leave' });
  if (!(await StaffLeave.exists({ staffId: st1._id }))) {
    await StaffLeave.create({ staffId: st1._id, type: 'Casual', from: new Date(Date.now() + 7 * DAY), to: new Date(Date.now() + 8 * DAY), days: 2, reason: 'Attending a conference in Lahore.', filedBy: u.t1._id });
    await StaffLeave.create({ staffId: st1._id, type: 'Sick', from: new Date(Date.now() - 40 * DAY), to: new Date(Date.now() - 39 * DAY), days: 2, reason: 'Flu', status: 'Approved', decidedAt: new Date(Date.now() - 41 * DAY) });
    summary.push({ item: 'staff leave teacher1', status: 'created' });
  }

  // IT tickets.
  const itStaff = await User.findOne({ email: 'it@feham.com' }).select('_id name').lean();
  const ticket = (no, doc) => upsert(`ticket ${no}`, SupportTicket, { ticketNo: no }, { ticketNo: no, ...doc });
  await ticket('TCK-DEMO-001', { userId: u.s4._id, category: 'Network & Wi-Fi', priority: 'High', subject: 'Wi-Fi drops in the CS block', description: 'The connection drops every few minutes on the second floor.', status: 'InProgress', assignedTo: itStaff?._id,
    comments: [{ by: itStaff?._id, byName: itStaff?.name || 'IT', byRole: 'Admin', body: 'We are replacing the access point on the second floor this week.' }, { by: itStaff?._id, byName: itStaff?.name || 'IT', byRole: 'Admin', body: 'AP model is EOL, ordered a replacement.', internal: true }] });
  await ticket('TCK-DEMO-002', { userId: u.t2._id, category: 'LMS / Feham', priority: 'Normal', subject: 'Cannot upload a 25 MB lecture video', description: 'The upload fails with "file too large".', status: 'Open' });
  await ticket('TCK-DEMO-003', { userId: u.s1._id, category: 'Account & login', priority: 'Low', subject: 'Change my university email display name', description: 'My name is misspelt on the portal.', status: 'Resolved', resolvedAt: new Date(),
    comments: [{ by: itStaff?._id, byName: itStaff?.name || 'IT', byRole: 'Admin', body: 'Fixed. Please log out and in again.' }] });
}

// Phase 7: weekly timetable slots and online class links for the dashboards.
async function dashboards(u, offs) {
  const plan = [
    [offs.pf, u.t1, [[1, '08:30 AM'], [3, '08:30 AM']], 'Lab 2', 'https://meet.jit.si/FehamDemo-CS101-A'],
    [offs.pfB, u.t3, [[2, '10:00 AM'], [4, '10:00 AM']], 'Lab 1', ''],
    [offs.dm, u.t2, [[1, '11:00 AM'], [4, '11:00 AM']], 'Room 101', 'https://meet.jit.si/FehamDemo-CS102'],
    [offs.eng, u.t2, [[2, '09:00 AM'], [5, '09:00 AM']], 'Hall A', ''],
  ];
  for (const [o, teacher, times, room, link] of plan) {
    for (const [day, time] of times) {
      await upsert(`timetable ${o.lms.title} day ${day}`, TimetableSlot, { teacherId: teacher._id, courseId: o.lms._id, day }, { teacherId: teacher._id, courseId: o.lms._id, day, time, room, title: o.lms.title });
    }
    await CourseOffering.updateOne({ _id: o.off._id }, { $set: { onlineClassUrl: link } });
  }
}

runSeed('seed UMS demo data', async () => {
  const u = await people();
  const s = await structure();
  const admin = await User.findOne({ role: 'Admin', adminType: 'SuperAdmin' }).select('_id').lean();

  const pf = await offering('OFF-UMS-CS101-A', s, s.catalog.pf, ['cs1a'], u.t1, 'Mon/Wed 08:30 · Lab 2');
  const pfB = await offering('OFF-UMS-CS101-B', s, s.catalog.pf, ['cs1b'], u.t3, 'Tue/Thu 10:00 · Lab 1');
  const dm = await offering('OFF-UMS-CS102', s, s.catalog.dm, ['cs1a', 'cs1b'], u.t2, 'Merged CS-1A + CS-1B · Room 101');
  const eng = await offering('OFF-UMS-GE101', s, s.catalog.eng, ['cs1a', 'se1a'], u.t2, 'Merged across departments: BSCS-1A + BSSE-1A · Hall A');

  const by = (sec) => STUDENTS.filter((x) => x.section === sec).map((x) => u[x.key]);
  for (const st of by('cs1a')) { await enrol(s, pf, st, 'cs1a', admin); await enrol(s, dm, st, 'cs1a', admin); await enrol(s, eng, st, 'cs1a', admin); }
  for (const st of by('cs1b')) { await enrol(s, pfB, st, 'cs1b', admin); await enrol(s, dm, st, 'cs1b', admin); }
  for (const st of by('se1a')) await enrol(s, eng, st, 'se1a', admin);

  await coursework(pf, u.t1, by('cs1a'));
  await coursework(dm, u.t2, [...by('cs1a'), ...by('cs1b')]);
  await coursework(eng, u.t2, [...by('cs1a'), ...by('se1a')]);
  await examinations(s, u, { pf, dm, eng }, by, admin);
  await finance(s, u);
  await communication(s, u, { pf }, admin);
  await offices(s, u);
  await dashboards(u, { pf, pfB, dm, eng });

  console.table(summary);
  console.log(`\nDemo logins (password ${PASSWORD}):`);
  console.log('  Teachers: ums.teacher1@feham.test (CS101-A), ums.teacher2@feham.test (merged CS102 + GE101), ums.teacher3@feham.test (CS101-B)');
  console.log('  Students: ums.student1..6@feham.test (student3, student5 and student6 are below the attendance threshold in one course each)');
  console.log('  Exams: Spring 2026 results published (CGPA); Fall 2026 CS101-A midterm published, sessional waiting for review (exams@feham.com),');
  console.log('         CS102 midterm marks half entered by ums.teacher2, GE101 midterm submitted; finals upcoming.');
console.log('  Communication: announcements (university, CS department, Examination office), messages (student1 ↔ teacher1, student2 → Accounts),');
console.log('         a CS101-A forum thread, applications in every state (studentaffairs@feham.com, it@feham.com, exams@feham.com).');
console.log('  Offices: admission@ (4 applications), library@ (6 books, overdue loan, unpaid fine), hr@ (6 staff, teacher1 leave pending), it@ (3 tickets).');
console.log('  Dashboards: weekly timetable for every class; CS101-A and CS102 have online class links (student portal).');
console.log('  Fees (accounts@feham.com): student1/6 paid, student2 part paid, student3 overdue, student5 overdue + part paid, student4 due soon (scholarship).');
});
