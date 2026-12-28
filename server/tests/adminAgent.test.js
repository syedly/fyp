// Admin AI assistant: strict server-side RBAC, the confirmation gate and the audit log. No database is needed:
// model calls are replaced in memory, and a tiny stand-in AI engine receives the connected-app calls.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'admin-agent-tests-only-secret';
const ENGINE_PORT = 18500 + Math.floor(Math.random() * 1000);
process.env.AI_ENGINE_URL = `http://127.0.0.1:${ENGINE_PORT}`;

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const axios = require('axios');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const AdminAgentAuditLog = require('../src/models/AdminAgentAuditLog');
const AdminAgentProposal = require('../src/models/AdminAgentProposal');
const User = require('../src/models/User');
const Quiz = require('../src/models/Quiz');
const tools = require('../src/services/adminAgent/tools');
const { redact } = require('../src/services/adminAgent/audit');
const controller = require('../src/controllers/adminAgentController');

const oid = () => new mongoose.Types.ObjectId();
const USERS = {
  super: { _id: oid(), name: 'Super Admin', email: 'admin@feham.test', role: 'Admin', adminType: 'SuperAdmin', permissions: [] },
  affairs: { _id: oid(), name: 'Student Affairs', email: 'affairs@feham.test', role: 'Admin', adminType: 'SubAdmin', subAdminOffice: 'Student Affairs', permissions: ['admin.students.view', 'admin.sites.moderate'] },
  student: { _id: oid(), name: 'Ayesha Student', email: 'ayesha@feham.test', role: 'Student', permissions: [] },
  teacher: { _id: oid(), name: 'Tariq Teacher', email: 'tariq@feham.test', role: 'Teacher', permissions: [] },
};
const OTHER_STUDENT = { _id: oid(), name: 'Bilal Student', email: 'bilal@feham.test', role: 'Student', status: 'Active' };

/* ---------- in-memory stand-ins for the database ---------- */
const audits = [];
AdminAgentAuditLog.create = async (doc) => { audits.push(doc); return doc; };

const proposals = new Map();
function proposalDoc(fields) {
  const doc = { ...fields };
  doc.save = async () => { proposals.set(String(doc._id), doc); return doc; };
  return doc;
}
AdminAgentProposal.create = async (fields) => {
  const doc = proposalDoc({ _id: oid(), status: 'pending', result: null, error: '', decidedAt: null, ...fields });
  proposals.set(String(doc._id), doc);
  return doc;
};
AdminAgentProposal.findOne = async ({ _id, adminId }) => {
  const doc = proposals.get(String(_id));
  return doc && String(doc.adminId) === String(adminId) ? doc : null;
};
AdminAgentProposal.findOneAndUpdate = async ({ _id, status }, { $set }) => {
  const doc = proposals.get(String(_id));
  if (!doc || doc.status !== status) return null;
  Object.assign(doc, $set);
  return doc;
};

const chain = (value) => ({ select: () => chain(value), lean: async () => value, sort: () => chain(value), limit: () => chain(value) });
User.findById = (id) => chain([OTHER_STUDENT, ...Object.values(USERS)].find((u) => String(u._id) === String(id)) || null);
Quiz.find = () => chain([]);
// Every other model: no records (the delete check counts records in many collections).
const recordCounts = {};
for (const name of mongoose.modelNames()) {
  mongoose.model(name).countDocuments = async () => recordCounts[name] || 0;
}

/* ---------- the API under test, with the real handlers and a test sign-in ---------- */
function startApi() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const user = USERS[req.get('x-test-user')];
    if (!user) return res.status(401).json({ error: 'Unauthorized' });
    req.authUser = user;
    req.user = { sub: String(user._id), role: user.role };
    next();
  });
  const adminOnly = (req, res, next) => (req.authUser.role === 'Admin' ? next() : res.status(403).json({ error: 'Admin access required' }));
  app.get('/tools', controller.listTools);
  app.post('/tools/:name', controller.runTool);
  app.get('/proposals/:id', adminOnly, controller.getProposal);
  app.post('/proposals/:id/confirm', adminOnly, controller.confirmProposal);
  app.post('/proposals/:id/cancel', adminOnly, controller.cancelProposal);
  return new Promise((resolve) => {
    const server = app.listen(0, () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` }));
  });
}

async function call(base, who, method, path, body, headers = {}) {
  const response = await axios({ method, url: `${base}${path}`, data: body, headers: { 'x-test-user': who, ...headers }, validateStatus: () => true });
  return response;
}

test('tool definitions: Super Admin all, Sub Admin by permission, students and teachers none', () => {
  const names = (who) => tools.declarationsFor(USERS[who]).map((t) => t.name);
  assert.equal(names('super').length, 17);
  assert.ok(names('super').includes('delete_user_account'));
  assert.deepEqual(names('affairs').sort(), ['decide_student_site', 'get_academic_structure', 'get_platform_stats', 'get_schedules', 'get_user_overview', 'search_knowledge_base', 'search_users']);
  assert.deepEqual(names('student'), []);
  assert.deepEqual(names('teacher'), []);
});

test('students cannot run admin tools, see others, or slip past validation', async () => {
  const { server, base } = await startApi();
  try {
    audits.length = 0;
    let r = await call(base, 'student', 'get', '/tools');
    assert.deepEqual(r.data.tools, []);

    r = await call(base, 'student', 'post', '/tools/search_users', { arguments: { query: 'a' } });
    assert.equal(r.status, 403);
    assert.equal(r.data.code, 'ADMIN_ONLY');

    r = await call(base, 'student', 'post', '/tools/delete_user_account', { arguments: { userId: String(OTHER_STUDENT._id), reason: 'testing it' } });
    assert.equal(r.status, 403);
    assert.equal(r.data.code, 'ADMIN_ONLY');
    assert.equal(audits.at(-1).resultStatus, 'denied', 'a refused write attempt is audited');
    assert.equal(audits.at(-1).action, 'delete_user_account');

    for (const name of ['send_email', 'decide_student_site', 'run_composio_action', 'update_user_account', 'get_platform_stats']) {
      r = await call(base, 'teacher', 'post', `/tools/${name}`, { arguments: {} });
      assert.equal(r.status, 403, `${name} must be refused for a teacher`);
    }

    // A read tool is open to students, but only for their own account.
    r = await call(base, 'student', 'post', '/tools/get_user_overview', { arguments: { userId: String(OTHER_STUDENT._id) } });
    assert.equal(r.status, 403);
    assert.equal(r.data.code, 'OWN_DATA_ONLY');
    r = await call(base, 'student', 'post', '/tools/get_schedules', { arguments: { email: OTHER_STUDENT.email } });
    assert.equal(r.status, 403);
    assert.equal(r.data.code, 'OWN_DATA_ONLY');

    // Unknown tools and invalid input.
    r = await call(base, 'super', 'post', '/tools/drop_database', { arguments: {} });
    assert.equal(r.status, 404);
    r = await call(base, 'super', 'post', '/tools/update_quiz_or_grade', { arguments: { quizId: 'not-an-id', reason: 'x' } });
    assert.equal(r.status, 400);
    assert.equal(r.data.code, 'VALIDATION_ERROR');
    r = await call(base, 'super', 'post', '/tools/delete_user_account', { arguments: { userId: String(OTHER_STUDENT._id), reason: 'ok reason', extra: 1 } });
    assert.equal(r.status, 400, 'unknown fields are refused (strict schemas)');
  } finally { server.close(); }
});

test('Sub Admins are limited to their checkboxes', async () => {
  const { server, base } = await startApi();
  try {
    const r = await call(base, 'affairs', 'post', '/tools/delete_user_account', { arguments: { userId: String(OTHER_STUDENT._id), reason: 'not mine' } });
    assert.equal(r.status, 403);
    assert.equal(r.data.code, 'MISSING_PERMISSION');
  } finally { server.close(); }
});

test('deleting an account needs Confirm in the app; the AI engine cannot confirm', async () => {
  const { server, base } = await startApi();
  try {
    audits.length = 0;
    let r = await call(base, 'super', 'post', '/tools/delete_user_account', { arguments: { userId: String(OTHER_STUDENT._id), reason: 'duplicate account' } });
    assert.equal(r.status, 200);
    assert.equal(r.data.status, 'confirmation_required');
    assert.match(r.data.proposal.title, /Delete account: Bilal Student/);
    assert.equal(audits.at(-1).resultStatus, 'pending_confirmation');
    const id = r.data.proposal.id;

    r = await call(base, 'super', 'post', `/proposals/${id}/confirm`, {}, { 'X-Feham-Agent': 'chat' });
    assert.equal(r.status, 403);
    assert.equal(r.data.code, 'CONFIRM_IN_APP');

    r = await call(base, 'affairs', 'post', `/proposals/${id}/confirm`);
    assert.equal(r.status, 404, "another admin cannot confirm someone else's proposal");

    r = await call(base, 'super', 'post', `/proposals/${id}/cancel`);
    assert.equal(r.data.proposal.status, 'cancelled');
    assert.equal(audits.at(-1).resultStatus, 'cancelled');
    r = await call(base, 'super', 'post', `/proposals/${id}/confirm`);
    assert.equal(r.status, 409, 'a cancelled proposal never runs');
  } finally { server.close(); }
});

test('accounts with university records are never deleted', async () => {
  const { server, base } = await startApi();
  try {
    audits.length = 0;
    recordCounts.QuizSubmission = 3;
    const r = await call(base, 'super', 'post', '/tools/delete_user_account', { arguments: { userId: String(OTHER_STUDENT._id), reason: 'duplicate account' } });
    assert.equal(r.status, 409);
    assert.equal(r.data.code, 'HAS_RECORDS');
    assert.match(r.data.error, /3 quiz attempts/);
    assert.equal(audits.at(-1).resultStatus, 'failed');
  } finally {
    delete recordCounts.QuizSubmission;
    server.close();
  }
});

test('a confirmed connected-app write runs through the AI engine with a short admin_agent token', async () => {
  const seen = [];
  const engine = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const token = jwt.verify(String(req.headers.authorization).replace('Bearer ', ''), process.env.JWT_SECRET);
      seen.push({ path: req.url, token, body: JSON.parse(raw) });
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ status: 'completed', action: 'GOOGLECALENDAR_CREATE_EVENT', data: { id: 'evt-1' } }));
    });
  });
  await new Promise((resolve) => engine.listen(ENGINE_PORT, '127.0.0.1', resolve));
  const { server, base } = await startApi();
  try {
    audits.length = 0;
    let r = await call(base, 'super', 'post', '/tools/run_composio_action', { arguments: { toolkit: 'googlecalendar', action: 'GMAIL_FETCH_EMAILS' } });
    assert.equal(r.status, 400, 'an action of another app is refused');
    assert.equal(r.data.code, 'ACTION_NOT_ALLOWED');

    r = await call(base, 'super', 'post', '/tools/run_composio_action', {
      arguments: { toolkit: 'googlecalendar', action: 'GOOGLECALENDAR_CREATE_EVENT', arguments: { summary: 'Exam board' } },
    });
    assert.equal(r.data.status, 'confirmation_required');
    assert.equal(seen.length, 0, 'nothing reaches the app before Confirm');

    r = await call(base, 'super', 'post', `/proposals/${r.data.proposal.id}/confirm`);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.proposal.status, 'confirmed');
    assert.equal(seen.length, 1);
    assert.equal(seen[0].path, '/admin-agent/composio/execute');
    assert.equal(seen[0].token.type, 'ai');
    assert.equal(seen[0].token.ai, 'admin_agent');
    assert.equal(seen[0].token.role, 'Admin');
    assert.ok(seen[0].token.exp - seen[0].token.iat <= 120, 'the token lives at most 2 minutes');
    assert.deepEqual(audits.map((a) => a.resultStatus), ['failed', 'pending_confirmation', 'success']);
    assert.equal(audits.at(-1).via, 'confirmation');
  } finally {
    server.close();
    engine.close();
  }
});

test('audit log rows are append-only and never store secrets', async () => {
  await assert.rejects(AdminAgentAuditLog.updateOne({}, { $set: { resultStatus: 'success' } }).exec(), /append-only/);
  await assert.rejects(AdminAgentAuditLog.deleteMany({}).exec(), /append-only/);
  const clean = redact({ to: ['a@b.c'], password: 'hunter2', nested: { apiKey: 'k', note: 'ok' } });
  assert.equal(clean.password, '[removed]');
  assert.equal(clean.nested.apiKey, '[removed]');
  assert.equal(clean.nested.note, 'ok');
});

/* ---------- Student Report skill ---------- */

const { insights } = require('../src/services/adminAgent/studentReport');
const { renderStudentReportPdf } = require('../src/services/adminAgent/studentReportPdf');
const skillController = require('../src/controllers/skillController');
const UserSkill = require('../src/models/UserSkill');
UserSkill.find = () => chain([]); // no custom skills

function fullReport() {
  const day = (n) => new Date(Date.UTC(2026, 8, 1 + n));
  const attempts = Array.from({ length: 40 }, (_, i) => ({
    date: day(i * 2), quiz: `Week ${i + 1} quiz on a fairly long topic name`, course: 'CS101 Programming Fundamentals',
    score: i % 7 === 0 ? 35 : 55 + (i % 5) * 9, passed: i % 7 !== 0, flagged: i === 13, autoSubmitted: false,
  }));
  const report = {
    generatedAt: new Date('2026-12-28T10:00:00Z'), generatedBy: { name: 'Super Admin', email: 'admin@feham.test' },
    profile: {
      id: 'x', name: 'Ayesha Khan', email: 'ayesha@feham.test', personalEmail: 'ayesha@example.com', rollNumber: 'BSCS-F26-7',
      program: 'BSCS Computer Science', section: 'A', semester: 3, academicStatus: 'Active', accountStatus: 'Active',
      department: 'CS Computing', memberSince: day(0), lastSignIn: new Date('2026-10-01'),
    },
    quizzes: {
      attempts,
      stats: { total: 40, counted: 39, average: 61.2, median: 64, best: 91, worst: 35, passed: 33, passRate: 85, flagged: 1, trend: { earlierAverage: 55, recentAverage: 68, change: 13 } },
      byMonth: [{ month: '2026-09', attempts: 15, average: 58, best: 91 }, { month: '2026-10', attempts: 25, average: 66, best: 91 }],
    },
    quizzesCreated: [{ title: 'Pointers practice', questions: 10, createdAt: day(3), mode: 'peer-to-peer', attempts: 4, averageScore: 72 }],
    courses: {
      enrolled: ['CS101', 'CS102', 'MA101', 'EN101', 'PH101', 'CS103'].map((code) => ({ course: `${code} A long course title for wrapping`, creditHours: 3, teacher: 'Dr. Tariq Mehmood', semester: 'Fall 2026', status: 'Enrolled' })),
      results: [{ course: 'CS100 Intro', semester: 'Spring 2026', creditHours: 3, percentage: 82, grade: 'A-', gradePoints: 3.67, passed: true }, { course: 'MA100 Calculus', semester: 'Spring 2026', creditHours: 3, percentage: 44, grade: 'F', gradePoints: 0, passed: false }],
      cgpa: 1.84, creditsEarned: 3, failedCourses: ['MA100 Calculus'],
    },
    attendance: { total: 120, overallPercent: 71, courses: [{ course: 'CS101 Programming', total: 60, present: 38, late: 2, absent: 20, leave: 0, percent: 67 }, { course: 'MA101 Calculus II', total: 60, present: 44, late: 1, absent: 15, leave: 0, percent: 75 }] },
    work: {
      assignments: [{ assignment: 'Lab 1', course: 'CS101', submittedAt: day(5), late: true, status: 'Graded', marks: 7, totalMarks: 10 }],
      plagiarismReviews: [{ assignment: 'Lab 2', overlapPercent: 64 }],
      exams: [{ exam: 'Midterm', type: 'Midterm', course: 'CS101', date: day(40), marks: 31, totalMarks: 50, absent: false }, { exam: 'Quiz exam', type: 'Quiz', course: 'MA101', date: day(41), marks: null, totalMarks: 20, absent: true }],
      gradeOverrides: 1,
    },
    engagement: {
      site: { address: '/org/ayesha/', status: 'pending_approval', live: false, lastDecision: 'request_changes', reviewNote: '', publishedAt: null, history: [{ date: day(50), action: 'request_changes', version: 2, note: 'Remove the phone number.' }] },
      blogPosts: [{ title: 'My first post', status: 'published', date: day(9) }], schedules: [{ title: 'Revise', status: 'active', cron: '0 8 * * 1', nextRunAt: day(90) }],
      workspaceItems: 12, aiRequestsLast30Days: { chat: 30, practice: 4 }, recordHistory: [{ date: day(0), type: 'Admitted', semester: 1, status: 'Active', remarks: 'Section A', source: 'office' }],
    },
    timetable: [{ day: 'Monday', time: '09:00-10:30', course: 'CS101 Programming', room: 'R-12 (Main)' }],
  };
  report.insights = insights(report);
  return report;
}

test('the report finds strengths and concerns from fixed rules', () => {
  const { strengths, concerns } = fullReport().insights;
  assert.ok(strengths.some((s) => /Improving/.test(s)));
  assert.ok(concerns.some((c) => /Attendance 71% is below the 75%/.test(c)));
  assert.ok(concerns.some((c) => /Attendance shortage in CS101 Programming \(67%\)/.test(c)));
  assert.ok(concerns.some((c) => /CGPA 1.84 is below 2.0/.test(c)));
  assert.ok(concerns.some((c) => /Failed course: MA100 Calculus/.test(c)));
  assert.ok(concerns.some((c) => /flagged for possible cheating/.test(c)));
  assert.ok(concerns.some((c) => /submitted late/.test(c)));
  assert.ok(concerns.some((c) => /plagiarism review/.test(c)));
  assert.ok(concerns.some((c) => /Absent from 1 exam/.test(c)));
  assert.ok(concerns.some((c) => /Inactive: last signed in/.test(c)));
});

test('a fully populated report renders as a multi-page PDF', async () => {
  const pdf = await renderStudentReportPdf(fullReport());
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  const pages = (pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length;
  assert.ok(pages >= 4, `expected several pages, got ${pages}`);
  assert.ok(pdf.length < 200 * 1024, 'stays small');
});

test('students and teachers cannot make student reports, and it is not in the general admin tool list', async () => {
  assert.ok(!tools.declarationsFor(USERS.super).some((t) => t.name === 'generate_student_report'));
  const { server, base } = await startApi();
  try {
    for (const who of ['student', 'teacher']) {
      const r = await call(base, who, 'post', '/tools/generate_student_report', { arguments: { email: OTHER_STUDENT.email } });
      assert.equal(r.status, 403, who);
    }
  } finally { server.close(); }
});

test('the Student Report skill is on for admins only, and turning it off sticks', async () => {
  const run = (handler, user) => new Promise((resolve) => {
    User.findById = () => ({ select: () => Promise.resolve(user) });
    handler({ user: { sub: 'u' }, params: { skillId: 'student_report' }, body: { enabled: false } }, {
      status(code) { this.code = code; return this; }, json(body) { resolve({ code: this.code || 200, body }); },
    }, (err) => resolve({ err }));
  });
  const oldAdmin = { role: 'Admin', enabledSkills: ['create_quiz', 'get_my_learning_data'], disabledSkills: [], save: async () => {} };
  let r = await run(skillController.listActiveSkills, oldAdmin);
  assert.deepEqual(r.body.enabledBuiltIns.sort(), ['get_my_learning_data', 'student_report'], 'an existing admin gets the new skill, but not the quiz builder');
  const student = { role: 'Student', enabledSkills: ['create_quiz', 'get_my_learning_data', 'student_report'], disabledSkills: [] };
  r = await run(skillController.listActiveSkills, student);
  assert.ok(!r.body.enabledBuiltIns.includes('student_report'), 'never on for a student, even if saved');
  r = await run(skillController.updateBuiltInSkill, { ...student, save: async () => {} });
  assert.equal(r.code, 403);
  r = await run(skillController.updateBuiltInSkill, oldAdmin);
  assert.equal(r.body.enabled, false);
  assert.ok(oldAdmin.disabledSkills.includes('student_report'));
  r = await run(skillController.listActiveSkills, oldAdmin);
  assert.ok(!r.body.enabledBuiltIns.includes('student_report'), 'stays off after the admin turned it off');
});

/* ---------- creating students needs a real program (and no card for impossible accounts) ---------- */

const DegreeProgram = require('../src/models/DegreeProgram');

test('no degree programs: a clear refusal before any confirmation card', async () => {
  const { server, base } = await startApi();
  try {
    audits.length = 0;
    const before = proposals.size;
    const r = await call(base, 'super', 'post', '/tools/create_user_account', { arguments: { role: 'Student', firstName: 'Hassnain', program: 'BSCS', personalEmail: 'hassnain.org@feham.test' } });
    assert.equal(r.status, 409);
    assert.equal(r.data.code, 'NO_PROGRAMS');
    assert.match(r.data.error, /create_degree_program/);
    assert.equal(proposals.size, before, 'no card for an account that cannot be created');
    assert.equal(audits.at(-1).resultStatus, 'failed');
  } finally { server.close(); }
});

test('an unknown program name is refused with the list of real programs', async () => {
  const original = { count: DegreeProgram.countDocuments, find: DegreeProgram.find };
  DegreeProgram.countDocuments = async () => 2;
  DegreeProgram.find = (filter) => chain(filter.$or ? [] : [{ code: 'BSSE', name: 'BS Software Engineering' }, { code: 'BSAI', name: 'BS Artificial Intelligence' }]);
  const { server, base } = await startApi();
  try {
    const r = await call(base, 'super', 'post', '/tools/create_user_account', { arguments: { role: 'Student', firstName: 'Hassnain', program: 'BSCS' } });
    assert.equal(r.status, 404);
    assert.match(r.data.error, /No degree program is called "BSCS"\. The degree programs are: BSSE BS Software Engineering, BSAI BS Artificial Intelligence/);
  } finally {
    DegreeProgram.countDocuments = original.count;
    DegreeProgram.find = original.find;
    server.close();
  }
});

test('creating a degree program or a term needs Confirm, and lists what will be created', async () => {
  const original = DegreeProgram.findOne;
  DegreeProgram.findOne = () => chain(null);
  const Department = require('../src/models/Department');
  const AcademicFaculty = require('../src/models/AcademicFaculty');
  const AcademicSession = require('../src/models/AcademicSession');
  const keep = { dep: Department.findOne, fac: AcademicFaculty.findOne, ses: AcademicSession.findOne, depFind: Department.find, facFind: AcademicFaculty.find };
  Department.find = () => chain([]);
  AcademicFaculty.find = () => chain([]);
  Department.findOne = () => chain(null);
  AcademicFaculty.findOne = () => chain(null);
  AcademicSession.findOne = () => chain(null);
  const { server, base } = await startApi();
  try {
    let r = await call(base, 'super', 'post', '/tools/create_degree_program', { arguments: { code: 'BSCS', name: 'BS Computer Science' } });
    assert.equal(r.status, 400, 'a new program needs a department');
    assert.equal(r.data.code, 'DEPARTMENT_REQUIRED');
    r = await call(base, 'super', 'post', '/tools/create_degree_program', {
      arguments: { code: 'BSCS', name: 'BS Computer Science', departmentCode: 'CS', departmentName: 'Computer Science', facultyCode: 'FOC', facultyName: 'Faculty of Computing' },
    });
    assert.equal(r.data.status, 'confirmation_required');
    assert.match(r.data.proposal.summary, /New faculty: FOC Faculty of Computing/);
    assert.match(r.data.proposal.summary, /New department: CS Computer Science/);
    assert.match(r.data.proposal.summary, /New degree program: BSCS BS Computer Science/);
    r = await call(base, 'super', 'post', '/tools/create_academic_term', { arguments: { season: 'Fall', year: 2026 } });
    assert.equal(r.data.status, 'confirmation_required');
    assert.match(r.data.proposal.title, /Fall 2026/);
    r = await call(base, 'affairs', 'post', '/tools/create_degree_program', { arguments: { code: 'BSCS', name: 'BS Computer Science' } });
    assert.equal(r.status, 403, 'needs the programs permission');
  } finally {
    DegreeProgram.findOne = original;
    Department.findOne = keep.dep; AcademicFaculty.findOne = keep.fac; AcademicSession.findOne = keep.ses;
    Department.find = keep.depFind; AcademicFaculty.find = keep.facFind;
    server.close();
  }
});
