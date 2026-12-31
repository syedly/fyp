const { trusted: t } = require('mongoose');
const AcademicFaculty = require('../models/AcademicFaculty');
const Department = require('../models/Department');
const DegreeProgram = require('../models/DegreeProgram');
const CatalogCourse = require('../models/CatalogCourse');
const AcademicSession = require('../models/AcademicSession');
const ClassSection = require('../models/ClassSection');
const CourseOffering = require('../models/CourseOffering');
const ExamSchedule = require('../models/ExamSchedule');
const ImprovementRequest = require('../models/ImprovementRequest');
const AdmissionApplication = require('../models/AdmissionApplication');
const Announcement = require('../models/Announcement');
const Notification = require('../models/Notification');
const ClassAttendance = require('../models/ClassAttendance');
const AuditLog = require('../models/AuditLog');
const AiUsage = require('../models/AiUsage');
const User = require('../models/User');
const { hasPermission, isSuperAdmin } = require('../constants/permissions');
const scope = require('../services/adminScope');

const HUBS = ['structure', 'academics', 'people', 'teaching', 'communication', 'system'];
const dayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const dayAgo = () => new Date(Date.now() - 24 * 3600 * 1000);
const live = () => t({ $nin: ['Cancelled', 'Archived'] });
const stat = (key, label, value, extra = {}) => ({ key, label, value, ...extra });

/** The next published exam period that has not ended yet, as a short date range (or null). */
async function nextExam() {
  const x = await ExamSchedule.findOne({ status: 'Published', endDate: t({ $gte: dayStart() }) }).sort({ startDate: 1 }).select('title type startDate').lean();
  if (!x) return null;
  return { text: new Date(x.startDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), hint: x.title || x.type };
}

/** Cards that say something about a module need a permission of that module (any one of these prefixes / keys). */
const NEEDS = {
  faculties: ['admin.faculties.view', 'dept.courses.view'], departments: ['admin.departments.view', 'dept.dashboard.view'],
  programs: ['admin.programs.view', 'dept.courses.view'], courses: ['admin.courses.view', 'dept.courses.view'],
  sections: ['admin.sections.view', 'admin.offerings.view', 'dept.offerings.view'], offerings: ['admin.offerings.view', 'dept.offerings.view'],
  students: ['admin.students.view', 'admin.users.view', 'dept.students.view'], teachers: ['admin.teachers.view', 'admin.users.view', 'dept.teachers.view'],
  admins: ['admin.users.view'], pending: ['admission.applications.view'], apps: ['admission.applications.view'],
  att: ['admin.attendance.view', 'dept.attendance.view', 'admin.reports.view'], imp: ['exam.improvement.view'],
  users: ['admin.users.view'], audit: ['audit.logs.view'], ai: ['admin.ai.usage', 'admin.ai.manage'],
};

/** Filters of an account's own part of the university ({} everywhere for the whole university). */
async function areaOf(user) {
  if (!scope.isScoped(user)) return { faculty: {}, department: {}, own: {}, program: {}, offering: {}, students: {}, teachers: {}, held: {} };
  const [faculties, programs, offerings, teachers, students] = await Promise.all([
    scope.facultyIdsOf(user), scope.programIdsOf(user), scope.offeringIdsOf(user), scope.teacherIdsOf(user), scope.studentFilter(user),
  ]);
  const within = (ids) => t({ $in: ids });
  return {
    faculty: { _id: within(faculties) }, department: scope.deptFilter(user, '_id'), own: scope.deptFilter(user), program: { programId: within(programs) },
    offering: { _id: within(offerings) }, held: { offeringId: within(offerings) }, teachers: { _id: within(teachers) }, students,
  };
}

const BUILD = {
  async structure(user, area) {
    const [f, d, p, c] = await Promise.all([
      AcademicFaculty.countDocuments({ status: 'Active', ...area.faculty }),
      Department.countDocuments({ status: 'Active', ...area.department }),
      DegreeProgram.countDocuments({ status: 'Active', ...area.own }),
      CatalogCourse.countDocuments({ ...area.own }),
    ]);
    return [stat('faculties', 'Faculties', f, { icon: 'landmark' }), stat('departments', 'Departments', d, { icon: 'building' }),
      stat('programs', 'Degree Programs', p, { icon: 'cap' }), stat('courses', 'Courses', c, { icon: 'book' })];
  },
  async academics(user, area) {
    const [terms, sections, withTeacher, offerings, exam] = await Promise.all([
      AcademicSession.countDocuments({ status: 'Active' }),
      ClassSection.countDocuments({ status: 'Active', ...area.program }),
      CourseOffering.distinct('sectionId', { status: live(), ...area.program, teacherId: t({ $ne: null }), sectionId: t({ $ne: null }) }),
      CourseOffering.countDocuments({ status: live(), ...area.offering }),
      nextExam(),
    ]);
    return [
      stat('terms', 'Active Sessions', terms, { icon: 'calendar', pill: terms ? 'Active' : '' }),
      stat('sections', 'Total Sections', `${withTeacher.length}/${sections}`, { icon: 'grid', suffix: 'Assigned' }),
      stat('offerings', 'Course Offerings', offerings, { icon: 'calendar', suffix: 'Offerings' }),
      stat('exam', 'Upcoming Exams', exam ? exam.text : 'Not set', { icon: 'calendar', hint: exam?.hint || '' }),
    ];
  },
  async people(user, area) {
    const [s, tc, a, pending] = await Promise.all([
      User.countDocuments({ role: 'Student', status: 'Active', ...area.students }),
      User.countDocuments({ role: 'Teacher', status: 'Active', ...area.teachers }),
      User.countDocuments({ role: 'Admin', status: 'Active' }),
      AdmissionApplication.countDocuments({ status: t({ $in: ['Submitted', 'UnderReview'] }) }),
    ]);
    return [stat('students', 'Students', s, { icon: 'cap' }), stat('teachers', 'Teachers', tc, { icon: 'users' }),
      stat('admins', 'Admin accounts', a, { icon: 'shield' }), stat('pending', 'Pending Admissions', pending, { icon: 'inbox', pill: pending ? 'Needs review' : '' })];
  },
  async teaching(user, area) {
    const [today, exam, imp, published] = await Promise.all([
      ClassAttendance.countDocuments({ date: t({ $gte: dayStart() }), ...area.held }),
      nextExam(),
      ImprovementRequest.countDocuments({ status: 'Pending' }),
      ExamSchedule.countDocuments({ status: 'Published', endDate: t({ $gte: dayStart() }) }),
    ]);
    return [stat('att', 'Registers Today', today, { icon: 'check' }),
      stat('exam', 'Upcoming Exams', exam ? exam.text : 'Not set', { icon: 'calendar', hint: exam?.hint || '' }),
      stat('published', 'Published Schedules', published, { icon: 'grid' }),
      stat('imp', 'Improvement Requests', imp, { icon: 'inbox', pill: imp ? 'Pending' : '' })];
  },
  async communication(user) {
    const [ann, unread, apps] = await Promise.all([
      Announcement.countDocuments({}),
      Notification.countDocuments({ userId: user._id, readAt: null }),
      AdmissionApplication.countDocuments({ status: t({ $in: ['Submitted', 'UnderReview'] }) }),
    ]);
    return [stat('ann', 'Announcements', ann, { icon: 'megaphone' }), stat('unread', 'Unread Notifications', unread, { icon: 'bell' }),
      stat('apps', 'Open Applications', apps, { icon: 'inbox', pill: apps ? 'Needs review' : '' })];
  },
  async system() {
    const [users, audit, ai, terms] = await Promise.all([
      User.countDocuments({ status: 'Active' }),
      AuditLog.countDocuments({ createdAt: t({ $gte: dayAgo() }) }),
      AiUsage.countDocuments({ createdAt: t({ $gte: dayAgo() }) }),
      AcademicSession.countDocuments({ status: 'Active' }),
    ]);
    return [stat('users', 'Active Accounts', users, { icon: 'users' }), stat('audit', 'Audit Events (24h)', audit, { icon: 'shield' }),
      stat('ai', 'AI Requests (24h)', ai, { icon: 'sparkles' }), stat('terms', 'Active Sessions', terms, { icon: 'calendar' })];
  },
};

/** GET /api/admin/hub-stats?hub=academics — the summary cards above an admin hub (counts only). */
async function getHubStats(req, res, next) {
  try {
    const hub = String(req.query.hub || '');
    if (!HUBS.includes(hub)) return res.status(400).json({ error: 'Unknown hub' });
    const user = req.authUser;
    const stats = await BUILD[hub](user, await areaOf(user));
    res.json({ hub, stats: stats.filter((s) => isSuperAdmin(user) || !NEEDS[s.key] || hasPermission(user, ...NEEDS[s.key])) });
  } catch (err) { next(err); }
}

module.exports = { getHubStats, HUBS };
