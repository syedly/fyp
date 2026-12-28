/**
 * Full student progress report for admins: every record the platform holds about one student, gathered live from
 * the database (never cached or invented), with strengths and concerns computed from fixed rules.
 * buildStudentReport() returns the data; reportPdf.js turns it into the downloadable PDF.
 */
const DegreeProgram = require('../../models/DegreeProgram');
const ClassSection = require('../../models/ClassSection');
const Department = require('../../models/Department');
const Semester = require('../../models/Semester');
const User = require('../../models/User');
const Course = require('../../models/Course');
const CourseEnrollment = require('../../models/CourseEnrollment');
const CourseResult = require('../../models/CourseResult');
const CatalogCourse = require('../../models/CatalogCourse');
const ClassAttendance = require('../../models/ClassAttendance');
const Quiz = require('../../models/Quiz');
const QuizSubmission = require('../../models/QuizSubmission');
const GradebookEntry = require('../../models/GradebookEntry');
const Submission = require('../../models/Submission');
const AssignmentSubmission = require('../../models/AssignmentSubmission');
const Assignment = require('../../models/Assignment');
const ExamMark = require('../../models/ExamMark');
const Exam = require('../../models/Exam');
const BlogPost = require('../../models/BlogPost');
const StudentSite = require('../../models/StudentSite');
const SiteModerationLog = require('../../models/SiteModerationLog');
const Schedule = require('../../models/Schedule');
const Artifact = require('../../models/Artifact');
const AiUsage = require('../../models/AiUsage');
const StudentRecordEvent = require('../../models/StudentRecordEvent');
const { resolveTarget, namesById, offeringLabels, classTimetable } = require('./read');
const { AgentError, T, daysAgo } = require('./common');

const PASS_MARK = 50;
const ATTENDANCE_WARNING = 75;
const idOf = (value) => (value ? String(value) : null);
const round1 = (n) => Math.round(n * 10) / 10;
const avg = (list) => (list.length ? list.reduce((s, n) => s + n, 0) / list.length : null);
const monthOf = (date) => new Date(date).toISOString().slice(0, 7);

function median(list) {
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function courseName(label) {
  return label ? `${label.code ? `${label.code} ` : ''}${label.title || 'Course'}` : 'Course';
}

async function quizSection(studentId) {
  const attempts = await QuizSubmission.find({ studentId }).sort({ submittedAt: 1 }).limit(300)
    .select('quizId score flaggedForCheating submittedAt autoSubmitted offeringId').lean();
  const quizzes = await namesById(Quiz, attempts.map((a) => a.quizId), 'title courseId mode questions');
  const courses = await namesById(Course, [...quizzes.values()].map((q) => q.courseId), 'title');
  const offerings = await offeringLabels(attempts.map((a) => a.offeringId));
  const rows = attempts.map((a) => {
    const quiz = quizzes.get(idOf(a.quizId));
    const course = offerings.get(idOf(a.offeringId)) ? courseName(offerings.get(idOf(a.offeringId))) : courses.get(idOf(quiz?.courseId))?.title || '';
    return {
      date: a.submittedAt, quiz: quiz?.title || 'Quiz', course, score: a.score, questions: quiz?.questions?.length || null,
      passed: !a.flaggedForCheating && a.score >= PASS_MARK, flagged: !!a.flaggedForCheating, autoSubmitted: !!a.autoSubmitted,
    };
  });
  const counted = rows.filter((r) => !r.flagged).map((r) => r.score);
  const half = Math.floor(counted.length / 2);
  const firstHalf = avg(counted.slice(0, half));
  const secondHalf = avg(counted.slice(counted.length - half));
  const byMonth = {};
  for (const r of rows.filter((x) => !x.flagged)) (byMonth[monthOf(r.date)] ||= []).push(r.score);
  return {
    attempts: rows,
    stats: {
      total: rows.length,
      counted: counted.length,
      average: counted.length ? round1(avg(counted)) : null,
      median: median(counted),
      best: counted.length ? Math.max(...counted) : null,
      worst: counted.length ? Math.min(...counted) : null,
      passed: rows.filter((r) => r.passed).length,
      passRate: counted.length ? Math.round((rows.filter((r) => r.passed).length / counted.length) * 100) : null,
      flagged: rows.filter((r) => r.flagged).length,
      trend: counted.length >= 4 ? { earlierAverage: round1(firstHalf), recentAverage: round1(secondHalf), change: round1(secondHalf - firstHalf) } : null,
    },
    byMonth: Object.entries(byMonth).sort(([a], [b]) => a.localeCompare(b))
      .map(([month, scores]) => ({ month, attempts: scores.length, average: round1(avg(scores)), best: Math.max(...scores) })),
  };
}

async function quizzesCreatedSection(studentId) {
  const created = await Quiz.find({ creatorId: studentId }).sort({ createdAt: -1 }).limit(100).select('title questions createdAt mode').lean();
  const counts = created.length
    ? await QuizSubmission.aggregate([{ $match: { quizId: { $in: created.map((q) => q._id) } } }, { $group: { _id: '$quizId', attempts: { $sum: 1 }, average: { $avg: '$score' } } }])
    : [];
  const byQuiz = new Map(counts.map((c) => [String(c._id), c]));
  return created.map((q) => ({
    title: q.title, questions: q.questions?.length || 0, createdAt: q.createdAt, mode: q.mode,
    attempts: byQuiz.get(String(q._id))?.attempts || 0, averageScore: byQuiz.has(String(q._id)) ? Math.round(byQuiz.get(String(q._id)).average) : null,
  }));
}

async function coursesSection(studentId) {
  const [enrollments, results] = await Promise.all([
    CourseEnrollment.find({ studentId }).select('offeringId status semesterId createdAt').lean(),
    CourseResult.find({ studentId }).sort({ publishedAt: 1 }).select('offeringId catalogCourseId semesterId creditHours percentage grade gradePoints passed publishedAt').lean(),
  ]);
  const labels = await offeringLabels([...enrollments.map((e) => e.offeringId), ...results.map((r) => r.offeringId)]);
  const teachers = await namesById(User, [...labels.values()].map((l) => l.teacherId), 'name');
  const catalog = await namesById(CatalogCourse, results.map((r) => r.catalogCourseId), 'code title creditHours');
  const semesters = await namesById(Semester, [...enrollments.map((e) => e.semesterId), ...results.map((r) => r.semesterId)], 'name');
  const resultRows = results.map((r) => {
    const course = catalog.get(idOf(r.catalogCourseId)) || labels.get(idOf(r.offeringId)) || {};
    return {
      course: courseName(course), semester: semesters.get(idOf(r.semesterId))?.name || '',
      creditHours: r.creditHours ?? course.creditHours ?? null, percentage: r.percentage ?? null, grade: r.grade || '',
      gradePoints: r.gradePoints ?? null, passed: r.passed ?? null,
    };
  });
  const graded = resultRows.filter((r) => typeof r.gradePoints === 'number' && typeof r.creditHours === 'number' && r.creditHours > 0);
  const credits = graded.reduce((s, r) => s + r.creditHours, 0);
  return {
    enrolled: enrollments.map((e) => {
      const label = labels.get(idOf(e.offeringId));
      return { course: courseName(label), creditHours: label?.creditHours ?? null, teacher: teachers.get(idOf(label?.teacherId))?.name || '', semester: semesters.get(idOf(e.semesterId))?.name || '', status: e.status };
    }),
    results: resultRows,
    cgpa: credits ? Math.round((graded.reduce((s, r) => s + r.gradePoints * r.creditHours, 0) / credits) * 100) / 100 : null,
    creditsEarned: resultRows.filter((r) => r.passed).reduce((s, r) => s + (r.creditHours || 0), 0),
    failedCourses: resultRows.filter((r) => r.passed === false).map((r) => r.course),
  };
}

async function attendanceSection(studentId) {
  const rows = await ClassAttendance.aggregate([
    { $match: { studentId } },
    { $group: { _id: { offeringId: '$offeringId', status: '$status' }, count: { $sum: 1 } } },
  ]);
  const byOffering = new Map();
  for (const row of rows) {
    const key = idOf(row._id.offeringId) || 'none';
    const entry = byOffering.get(key) || { Present: 0, Absent: 0, Late: 0, 'Approved Leave': 0 };
    entry[row._id.status] = (entry[row._id.status] || 0) + row.count;
    byOffering.set(key, entry);
  }
  const labels = await offeringLabels([...byOffering.keys()].filter((k) => k !== 'none'));
  const courses = [...byOffering.entries()].map(([key, c]) => {
    const total = c.Present + c.Absent + c.Late + c['Approved Leave'];
    return { course: courseName(labels.get(key)), total, present: c.Present, late: c.Late, absent: c.Absent, leave: c['Approved Leave'], percent: total ? Math.round(((c.Present + c.Late) / total) * 100) : null };
  }).sort((a, b) => (a.percent ?? 101) - (b.percent ?? 101));
  const total = courses.reduce((s, c) => s + c.total, 0);
  const attended = courses.reduce((s, c) => s + c.present + c.late, 0);
  return { courses, total, overallPercent: total ? Math.round((attended / total) * 100) : null };
}

async function workSection(studentId) {
  const [submissions, uploads, marks, overrides] = await Promise.all([
    Submission.find({ studentId }).sort({ submittedAt: 1 }).limit(200).select('assignmentId offeringId submittedAt isLate status marks feedback').lean(),
    AssignmentSubmission.find({ studentId }).select('assignmentId overlapPercent reviewNeeded status submittedAt').lean(),
    ExamMark.find({ studentId }).select('examId offeringId marks absent').lean(),
    GradebookEntry.countDocuments({ studentId, source: 'manual-override' }),
  ]);
  const assignments = await namesById(Assignment, [...submissions.map((s) => s.assignmentId), ...uploads.map((u) => u.assignmentId)], 'title totalMarks dueAt');
  const exams = await namesById(Exam, marks.map((m) => m.examId), 'title type totalMarks startsAt offeringId');
  const labels = await offeringLabels([...submissions.map((s) => s.offeringId), ...marks.map((m) => m.offeringId), ...[...exams.values()].map((e) => e.offeringId)]);
  return {
    assignments: submissions.map((s) => {
      const a = assignments.get(idOf(s.assignmentId));
      return { assignment: a?.title || 'Assignment', course: labels.get(idOf(s.offeringId)) ? courseName(labels.get(idOf(s.offeringId))) : '', submittedAt: s.submittedAt, late: !!s.isLate, status: s.status, marks: s.marks ?? null, totalMarks: a?.totalMarks ?? null };
    }),
    plagiarismReviews: uploads.filter((u) => u.reviewNeeded).map((u) => ({ assignment: assignments.get(idOf(u.assignmentId))?.title || 'Assignment', overlapPercent: u.overlapPercent ?? null })),
    exams: marks.map((m) => {
      const e = exams.get(idOf(m.examId));
      return { exam: e?.title || 'Exam', type: e?.type || '', course: courseName(labels.get(idOf(m.offeringId || e?.offeringId))), date: e?.startsAt || null, marks: m.absent ? null : m.marks ?? null, totalMarks: e?.totalMarks ?? null, absent: !!m.absent };
    }),
    gradeOverrides: overrides,
  };
}

async function engagementSection(user) {
  const [site, posts, schedules, workspaceItems, aiUse, records] = await Promise.all([
    StudentSite.findOne({ studentId: user._id }).select('slug status publishedVersionId lastDecision reviewNote publishedAt submittedAt').lean(),
    BlogPost.find({ authorId: user._id }).sort({ createdAt: -1 }).limit(30).select('title status publishedAt createdAt').lean(),
    Schedule.find({ userId: user._id }).select('title status cronExpression nextRunAt').lean(),
    Artifact.countDocuments({ userId: user._id }),
    AiUsage.aggregate([{ $match: { userId: user._id, createdAt: { $gte: daysAgo(30) } } }, { $group: { _id: '$feature', count: { $sum: 1 } } }]),
    StudentRecordEvent.find({ studentId: user._id }).sort({ createdAt: 1 }).limit(60).select('type semester status remarks source createdAt').lean(),
  ]);
  const history = site ? await SiteModerationLog.find({ siteId: site._id }).sort({ createdAt: 1 }).limit(30).select('action note versionNumber createdAt').lean() : [];
  return {
    site: site ? {
      address: `/org/${site.slug}/`, status: site.status, live: !!site.publishedVersionId && site.status !== 'suspended',
      lastDecision: site.lastDecision || '', reviewNote: site.reviewNote || '', publishedAt: site.publishedAt || null,
      history: history.map((h) => ({ date: h.createdAt, action: h.action, version: h.versionNumber, note: h.note || '' })),
    } : null,
    blogPosts: posts.map((p) => ({ title: p.title, status: p.status, date: p.publishedAt || p.createdAt })),
    schedules: schedules.map((s) => ({ title: s.title, status: s.status, cron: s.cronExpression, nextRunAt: s.nextRunAt })),
    workspaceItems,
    aiRequestsLast30Days: Object.fromEntries(aiUse.map((u) => [u._id || 'other', u.count])),
    recordHistory: records.map((r) => ({ date: r.createdAt, type: r.type, semester: r.semester ?? null, status: r.status || '', remarks: r.remarks || '', source: r.source || '' })),
  };
}

/** Strengths and concerns from fixed rules (no AI), so every line can be traced to the numbers above it. */
function insights(report) {
  const strengths = [];
  const concerns = [];
  const q = report.quizzes.stats;
  if (q.average !== null) {
    if (q.average >= 80) strengths.push(`Strong quiz results: ${q.average}% average over ${q.counted} attempts.`);
    else if (q.average < PASS_MARK) concerns.push(`Quiz average ${q.average}% is below the ${PASS_MARK}% pass mark.`);
    if (q.passRate !== null && q.passRate < 60) concerns.push(`Passed only ${q.passed} of ${q.counted} quizzes (${q.passRate}%).`);
    if (q.trend && q.trend.change >= 10) strengths.push(`Improving: recent quizzes average ${q.trend.recentAverage}% vs ${q.trend.earlierAverage}% earlier (+${q.trend.change}).`);
    if (q.trend && q.trend.change <= -10) concerns.push(`Declining: recent quizzes average ${q.trend.recentAverage}% vs ${q.trend.earlierAverage}% earlier (${q.trend.change}).`);
  }
  const counted = report.quizzes.attempts.filter((a) => !a.flagged);
  const top = [...counted].sort((a, b) => b.score - a.score).filter((a) => a.score >= 85).slice(0, 3);
  if (top.length) strengths.push(`Best quizzes: ${top.map((a) => `${a.quiz} (${a.score}%)`).join(', ')}.`);
  const weak = [...counted].sort((a, b) => a.score - b.score).filter((a) => a.score < 60).slice(0, 3);
  if (weak.length) concerns.push(`Needs support in: ${weak.map((a) => `${a.quiz} (${a.score}%)`).join(', ')}.`);
  if (q.flagged) concerns.push(`${q.flagged} quiz attempt${q.flagged > 1 ? 's were' : ' was'} flagged for possible cheating.`);
  const att = report.attendance;
  if (att.overallPercent !== null) {
    if (att.overallPercent < ATTENDANCE_WARNING) concerns.push(`Attendance ${att.overallPercent}% is below the ${ATTENDANCE_WARNING}% requirement.`);
    else if (att.overallPercent >= 90) strengths.push(`Excellent attendance: ${att.overallPercent}%.`);
    const short = att.courses.filter((c) => c.percent !== null && c.percent < ATTENDANCE_WARNING);
    if (short.length) concerns.push(`Attendance shortage in ${short.map((c) => `${c.course} (${c.percent}%)`).join(', ')}.`);
  }
  const c = report.courses;
  if (c.cgpa !== null) {
    if (c.cgpa >= 3.5) strengths.push(`High CGPA: ${c.cgpa}.`);
    else if (c.cgpa < 2) concerns.push(`CGPA ${c.cgpa} is below 2.0.`);
  }
  if (c.failedCourses.length) concerns.push(`Failed course${c.failedCourses.length > 1 ? 's' : ''}: ${c.failedCourses.join(', ')}.`);
  const late = report.work.assignments.filter((a) => a.late).length;
  if (late) concerns.push(`${late} assignment${late > 1 ? 's were' : ' was'} submitted late.`);
  if (report.work.plagiarismReviews.length) concerns.push(`${report.work.plagiarismReviews.length} assignment upload(s) need a plagiarism review.`);
  if (report.work.exams.some((e) => e.absent)) concerns.push(`Absent from ${report.work.exams.filter((e) => e.absent).length} exam(s).`);
  const lastSignIn = report.profile.lastSignIn ? new Date(report.profile.lastSignIn) : null;
  if (!lastSignIn) concerns.push('Has never signed in.');
  else if (lastSignIn < daysAgo(30)) concerns.push(`Inactive: last signed in on ${lastSignIn.toISOString().slice(0, 10)}.`);
  if (report.quizzesCreated.length >= 5) strengths.push(`Active learner: created ${report.quizzesCreated.length} practice quizzes.`);
  if (report.engagement.site?.live) strengths.push(`Published an AI Site Studio portfolio at ${report.engagement.site.address}.`);
  const published = report.engagement.blogPosts.filter((p) => p.status === 'published').length;
  if (published) strengths.push(`Wrote ${published} published blog post${published > 1 ? 's' : ''}.`);
  return { strengths, concerns };
}

async function buildStudentReport(actor, { userId, email } = {}) {
  const user = await resolveTarget(actor, { userId, email });
  if (!user) throw new AgentError(400, 'Say which student: a userId, email or roll number (use search_users to find one).', 'TARGET_REQUIRED');
  if (user.role !== 'Student') throw new AgentError(400, `${user.name} is a ${user.role}, not a student: this report is for students.`, 'NOT_A_STUDENT');
  const [program, section, department] = await Promise.all([
    user.programId ? DegreeProgram.findById(user.programId).select('code name').lean() : null,
    user.sectionId ? ClassSection.findById(user.sectionId).select('name').lean() : null,
    user.departmentId ? Department.findById(user.departmentId).select('code name').lean() : null,
  ]);
  const [quizzes, quizzesCreated, courses, attendance, work, engagement, timetable] = await Promise.all([
    quizSection(user._id), quizzesCreatedSection(user._id), coursesSection(user._id), attendanceSection(user._id),
    workSection(user._id), engagementSection(user), classTimetable(user),
  ]);
  const report = {
    generatedAt: new Date(),
    generatedBy: { name: actor.name, email: actor.email },
    profile: {
      id: String(user._id), name: user.name, email: user.email, personalEmail: user.personalEmail || '', rollNumber: user.rollNumber || '',
      program: program ? `${program.code || ''} ${program.name || ''}`.trim() : '', section: section?.name || '',
      semester: user.currentSemester ?? null, academicStatus: user.academicStatus || '', accountStatus: user.status,
      department: department ? `${department.code || ''} ${department.name || ''}`.trim() : '',
      memberSince: user.createdAt || null, lastSignIn: user.lastLoginAt || null,
    },
    quizzes, quizzesCreated, courses, attendance, work, engagement, timetable,
  };
  report.insights = insights(report);
  return report;
}

/** The numbers the assistant should mention in chat (the PDF has the rest). */
function reportSummary(report) {
  const q = report.quizzes.stats;
  return {
    student: `${report.profile.name}${report.profile.rollNumber ? ` (${report.profile.rollNumber})` : ''}`,
    quizAttempts: q.total, quizAverage: q.average, passRate: q.passRate, flaggedAttempts: q.flagged,
    trend: q.trend, quizzesCreated: report.quizzesCreated.length,
    coursesEnrolled: report.courses.enrolled.length, cgpa: report.courses.cgpa, attendancePercent: report.attendance.overallPercent,
    assignmentsSubmitted: report.work.assignments.length, examsTaken: report.work.exams.length,
    site: report.engagement.site ? `${report.engagement.site.address} (${report.engagement.site.status})` : 'none',
    strengths: report.insights.strengths, concerns: report.insights.concerns,
  };
}

module.exports = { buildStudentReport, reportSummary, insights, PASS_MARK, ATTENDANCE_WARNING };

/* ---------- making the file ---------- */

/** A short Markdown version, kept as the Workspace item's text for search and "@" pins. */
function reportMarkdown(report) {
  const s = reportSummary(report);
  const p = (n) => (n === null || n === undefined ? '-' : `${n}%`);
  const lines = [
    `# Student progress report: ${report.profile.name}`,
    '',
    `Generated ${report.generatedAt.toISOString().slice(0, 10)} by ${report.generatedBy.name} from live Feham data.`,
    '',
    `- Roll number: ${report.profile.rollNumber || '-'} · Program: ${report.profile.program || '-'} · Section: ${report.profile.section || '-'}`,
    `- Quiz attempts: ${s.quizAttempts} · average ${p(s.quizAverage)} · pass rate ${p(s.passRate)}`,
    `- Courses enrolled: ${s.coursesEnrolled} · CGPA: ${s.cgpa ?? '-'} · attendance: ${p(s.attendancePercent)}`,
    `- Quizzes created: ${s.quizzesCreated} · site: ${s.site}`,
    '',
    '## Strengths',
    ...(s.strengths.length ? s.strengths.map((x) => `- ${x}`) : ['- None noted yet.']),
    '',
    '## Needs attention',
    ...(s.concerns.length ? s.concerns.map((x) => `- ${x}`) : ['- Nothing flagged.']),
  ];
  return lines.join('\n');
}

/**
 * Builds the report, renders the PDF and saves it to the admin's own Workspace (through the normal upload
 * controller, so storage and checks are the same as any file). Resolves { artifact, summary, filename }.
 */
async function generateStudentReport({ actor, app }, args) {
  // Loaded here: the renderer and the Workspace controller load this module's constants.
  const { renderStudentReportPdf } = require('./studentReportPdf');
  const { uploadArtifact } = require('../../controllers/artifactController');
  const { invokeController } = require('./invoke');
  const report = await buildStudentReport(actor, args);
  const pdf = await renderStudentReportPdf(report);
  const title = `Student report - ${report.profile.name} - ${report.generatedAt.toISOString().slice(0, 10)}`;
  const filename = `${title.replace(/[^\w .-]+/g, '').trim() || 'Student report'}.pdf`;
  const { status, body } = await invokeController(uploadArtifact, {
    actor,
    app,
    body: { title, source: 'ai', content: reportMarkdown(report), ...(args.threadId ? { threadId: args.threadId } : {}) },
    file: { buffer: pdf, originalname: filename, size: pdf.length, mimetype: 'application/pdf' },
  });
  if (status >= 300 || !body?.artifact) {
    throw new AgentError(status >= 400 ? status : 502, body?.error || 'The report was made but could not be saved to your Workspace.', body?.code || 'REPORT_SAVE_FAILED');
  }
  return {
    status: 'created',
    artifact: { id: String(body.artifact._id), title: body.artifact.title, type: body.artifact.type, version: body.artifact.version },
    filename,
    sizeKb: Math.round(pdf.length / 1024),
    studentId: report.profile.id,
    summary: reportSummary(report),
    note: 'The PDF is saved in your Workspace; a card to open and download it appears under this reply.',
  };
}

module.exports.reportMarkdown = reportMarkdown;
module.exports.generateStudentReport = generateStudentReport;
