/**
 * A student's academic record in one place (spec v2 Phase 13): per subject attendance, quiz, assignment and exam
 * figures, plus GPA / CGPA. Used by My Reports (AI analysis and the plain report) and the records exports. Only
 * real stored data: a figure that is not recorded is null, never estimated.
 */
const mongoose = require('mongoose');
const User = require('../models/User');
const DegreeProgram = require('../models/DegreeProgram');
const CourseEnrollment = require('../models/CourseEnrollment');
const CourseOffering = require('../models/CourseOffering');
const Exam = require('../models/Exam');
const ExamMark = require('../models/ExamMark');
const CourseResult = require('../models/CourseResult');
const Quiz = require('../models/Quiz');
const QuizSubmission = require('../models/QuizSubmission');
const Assignment = require('../models/Assignment');
const Submission = require('../models/Submission');
const ca = require('./classAttendance');
const { transcriptFor, round2 } = require('./results');

const t = (v) => mongoose.trusted(v);
const pct = (got, total) => (total > 0 ? Math.round((got / total) * 1000) / 10 : null);
const avg = (list) => (list.length ? Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 10) / 10 : null);

async function studentRecord(studentId) {
  const sid = String(studentId);
  const user = await User.findById(sid).select('name email registrationNo programId currentSemester role').lean();
  if (!user || user.role !== 'Student') return null;
  const enr = await CourseEnrollment.find({ studentId: sid, status: t({ $in: ['Enrolled', 'Completed'] }) }).select('offeringId status').lean();
  const offerings = await CourseOffering.find({ _id: t({ $in: enr.map((e) => e.offeringId) }) })
    .populate('catalogCourseId', 'code title creditHours').populate('semesterId', 'name startDate').populate('programId', 'name code').lean();
  const ids = offerings.map((o) => o._id);
  // Each offering's own LMS course plus the combined course of any merged class it was taught in.
  const targets = await ca.lmsTargets(ids);
  const lmsIds = [...targets.keys()];
  const coursesOf = (offeringId) => new Set([...targets].filter(([, offs]) => offs.includes(String(offeringId))).map(([c]) => c));

  const [entries, policy, exams, marks, results, quizzes, subs, transcript, program] = await Promise.all([
    ca.entriesFor(ids, { studentIds: [sid] }), ca.policy(),
    Exam.find({ offeringId: t({ $in: ids }), marksStatus: 'Published' }).select('offeringId title type totalMarks').lean(),
    ExamMark.find({ studentId: sid }).select('examId marks absent').lean(),
    CourseResult.find({ studentId: sid }).select('offeringId percentage grade gradePoints passed').lean(),
    Quiz.find({ courseId: t({ $in: lmsIds }), mode: 'teacher-led' }).select('_id courseId').lean(),
    Submission.find({ studentId: sid, status: 'Graded', courseId: t({ $in: lmsIds }) }).select('assignmentId courseId marks offeringId').lean(),
    transcriptFor(sid),
    user.programId ? DegreeProgram.findById(user.programId).select('name code').lean() : null,
  ]);
  const [quizSubs, assignments] = await Promise.all([
    QuizSubmission.find({ studentId: sid, quizId: t({ $in: quizzes.map((q) => q._id) }) }).select('quizId score').lean(),
    Assignment.find({ _id: t({ $in: subs.map((s) => s.assignmentId) }) }).select('totalMarks').lean(),
  ]);

  const att = ca.summarize(entries, (e) => e.offeringId);
  const markOf = new Map(marks.map((m) => [String(m.examId), m]));
  const resultOf = new Map(results.map((r) => [String(r.offeringId), r]));
  const quizCourse = new Map(quizzes.map((q) => [String(q._id), String(q.courseId)]));
  const totalOf = new Map(assignments.map((a) => [String(a._id), a.totalMarks]));

  const subjects = offerings.map((o) => {
    const key = String(o._id);
    const a = ca.withPercent(att.get(key) || ca.emptyCounts(), policy);
    const myExams = exams.filter((e) => String(e.offeringId) === key);
    let got = 0; let total = 0;
    for (const e of myExams) { const m = markOf.get(String(e._id)); if (m) { got += m.absent ? 0 : (m.marks || 0); total += e.totalMarks; } }
    const lms = coursesOf(o._id);
    const quizScores = quizSubs.filter((q) => lms.has(quizCourse.get(String(q.quizId)))).map((q) => q.score);
    const asg = subs.filter((s) => lms.has(String(s.courseId)) && (!s.offeringId || String(s.offeringId) === key) && totalOf.get(String(s.assignmentId))).map((s) => (s.marks / totalOf.get(String(s.assignmentId))) * 100);
    const r = resultOf.get(key);
    return {
      offeringId: o._id, code: o.catalogCourseId?.code || '', subject: o.catalogCourseId?.title || 'Course', semester: o.semesterId?.name || '',
      creditHours: o.catalogCourseId?.creditHours || null,
      attendance: a.percent, classes: a.held, short: !!a.short,
      quizzes: quizScores.length, quizAverage: avg(quizScores),
      assignments: asg.length, assignmentAverage: avg(asg),
      exams: myExams.length, examPercent: total ? pct(got, total) : null,
      result: r ? { percentage: r.percentage, grade: r.grade, gradePoints: r.gradePoints, passed: r.passed } : null,
    };
  }).sort((a, b) => String(b.semester).localeCompare(String(a.semester)) || a.code.localeCompare(b.code));

  const overallAtt = ca.withPercent(entries.reduce((c, e) => ca.addStatus(c, e.status), ca.emptyCounts()), policy);
  const semesters = transcript?.semesters?.map((s) => ({ name: s.name, gpa: s.gpa, cgpaToDate: s.cgpaToDate, creditsEarned: s.creditsEarned })) || [];
  return {
    student: { name: user.name, registrationNo: user.registrationNo || null, program: program?.name || offerings[0]?.programId?.name || null, semester: user.currentSemester ? `Semester ${user.currentSemester}` : null },
    attendance: { percent: overallAtt.percent, threshold: policy.threshold, classes: overallAtt.held },
    quizAverage: avg(quizSubs.map((q) => q.score)),
    assignmentAverage: avg(subjects.filter((s) => s.assignmentAverage != null).map((s) => s.assignmentAverage)),
    cgpa: transcript?.cgpa ?? null,
    gpa: semesters.length ? semesters[semesters.length - 1].gpa : null,
    semesters,
    subjects,
    generatedAt: new Date(),
  };
}

/** One score per subject from the figures that exist (result, else exams, quizzes and assignments). */
function subjectScore(s) {
  if (s.result?.percentage != null) return s.result.percentage;
  const parts = [s.examPercent, s.quizAverage, s.assignmentAverage].filter((v) => v != null);
  return parts.length ? round2(parts.reduce((a, b) => a + b, 0) / parts.length) : null;
}

/** The plain (rule-based) analysis: always available, and the yardstick the AI answer is checked against. */
function basicAnalysis(rec) {
  const scored = rec.subjects.map((s) => ({ ...s, score: subjectScore(s) }));
  const strengths = scored.filter((s) => s.score != null && s.score >= 75).sort((a, b) => b.score - a.score)
    .map((s) => ({ subject: s.subject, reason: `Average ${s.score}%${s.result?.grade ? ` (grade ${s.result.grade})` : ''}.` }));
  const improvements = scored.filter((s) => (s.score != null && s.score < 60) || s.short).sort((a, b) => (a.score ?? 100) - (b.score ?? 100))
    .map((s) => ({
      subject: s.subject,
      reason: [s.score != null && s.score < 60 ? `average ${s.score}%` : null, s.short ? `attendance ${s.attendance}% (required ${rec.attendance.threshold}%)` : null].filter(Boolean).join('; '),
      actions: [
        ...(s.short ? ['Attend every remaining class; talk to your teacher about the classes you missed.'] : []),
        ...(s.score != null && s.score < 60 ? ['Revise one topic of this subject each day and practise past questions.', 'Ask your teacher in office hours about the topics you find hardest.'] : []),
      ],
    }));
  return { strengths, improvements };
}

/**
 * Performance of every student in one course offering (spec v2 Phase 14, teacher class report): attendance,
 * teacher quiz and graded assignment averages, published exam percentage and the result, from stored data only.
 */
async function classPerformance(offeringId) {
  const o = await CourseOffering.findById(offeringId).populate('catalogCourseId', 'code title').populate('semesterId', 'name').lean();
  if (!o) return null;
  const roster = await ca.rosterOf(o._id);
  const ids = roster.map((s) => String(s._id));
  const lms = [...(await ca.lmsTargets([o._id])).keys()];
  const [entries, policy, exams, results, quizzes, assignments, enr] = await Promise.all([
    ca.entriesFor([o._id], { studentIds: ids }), ca.policy(),
    Exam.find({ offeringId: o._id, marksStatus: 'Published' }).select('_id totalMarks').lean(),
    CourseResult.find({ offeringId: o._id }).select('studentId percentage grade passed').lean(),
    lms.length ? Quiz.find({ courseId: t({ $in: lms }), mode: 'teacher-led' }).select('_id').lean() : [],
    lms.length ? Assignment.find({ courseId: t({ $in: lms }) }).select('_id totalMarks').lean() : [],
    CourseEnrollment.find({ offeringId: o._id, status: t({ $in: ['Enrolled', 'Completed'] }) }).populate('sectionId', 'name').select('studentId sectionId').lean(),
  ]);
  const [marks, quizSubs, subs] = await Promise.all([
    ExamMark.find({ examId: t({ $in: exams.map((e) => e._id) }), studentId: t({ $in: ids }) }).select('examId studentId marks absent').lean(),
    QuizSubmission.find({ quizId: t({ $in: quizzes.map((q) => q._id) }), studentId: t({ $in: ids }) }).select('studentId score').lean(),
    lms.length ? Submission.find({ courseId: t({ $in: lms }), status: 'Graded', studentId: t({ $in: ids }), offeringId: t({ $in: [o._id, null] }) }).select('studentId assignmentId marks').lean() : [],
  ]);
  const att = ca.summarize(entries, (e) => e.studentId);
  const totalOf = new Map(assignments.map((a) => [String(a._id), a.totalMarks]));
  const examTotal = new Map(exams.map((e) => [String(e._id), e.totalMarks]));
  const sectionOf = new Map(enr.map((e) => [String(e.studentId), e.sectionId?.name || '']));
  const resultOf = new Map(results.map((r) => [String(r.studentId), r]));
  const rows = roster.map((s) => {
    const sid = String(s._id);
    const a = ca.withPercent(att.get(sid) || ca.emptyCounts(), policy);
    const q = quizSubs.filter((x) => String(x.studentId) === sid).map((x) => x.score);
    const g = subs.filter((x) => String(x.studentId) === sid && totalOf.get(String(x.assignmentId))).map((x) => (x.marks / totalOf.get(String(x.assignmentId))) * 100);
    let got = 0; let total = 0;
    for (const m of marks) if (String(m.studentId) === sid) { got += m.absent ? 0 : (m.marks || 0); total += examTotal.get(String(m.examId)) || 0; }
    const r = resultOf.get(sid);
    return {
      studentId: sid, name: s.name, registrationNo: s.registrationNo, section: sectionOf.get(sid) || '',
      attendance: a.percent, classes: a.held, short: !!a.short, quizzes: q.length, quizAverage: avg(q), assignments: g.length,
      assignmentAverage: avg(g), examPercent: total ? pct(got, total) : null, result: r ? { percentage: r.percentage, grade: r.grade, passed: r.passed } : null,
    };
  });
  return {
    offering: { _id: o._id, code: o.catalogCourseId?.code || '', title: o.catalogCourseId?.title || 'Course', semester: o.semesterId?.name || '', teacherId: o.teacherId },
    threshold: policy.threshold, rows,
  };
}

module.exports = { studentRecord, subjectScore, basicAnalysis, classPerformance };
