/**
 * Early warning: which students are at academic risk in their live course offerings, and why.
 *
 * Signals per student per offering (all read from data the app already keeps):
 *  - attendance %   official registers, makeup classes and code check-ins (services/classAttendance), under the
 *                   attendance policy in System Settings;
 *  - coursework     assignments of the offering's LMS course(s) that are past their due date: missed vs. submitted;
 *  - scores         graded assignments (marks / total), course quiz scores (gradebook) and published exam marks,
 *                   averaged as percentages.
 *
 * Level:
 *  - High   any serious sign: attendance below the threshold, average below the passing percent, or 2+ missed
 *           assignments;
 *  - Watch  an early sign: attendance within 5 points of the threshold, average within 10 points of passing,
 *           or 1 missed assignment;
 *  - OK     nothing to flag.
 * riskScore (serious = 2, early = 1) orders the lists. Nothing is stored: it is always computed from live data.
 */
const mongoose = require('mongoose');
const CourseEnrollment = require('../models/CourseEnrollment');
const Assignment = require('../models/Assignment');
const Submission = require('../models/Submission');
const GradebookEntry = require('../models/GradebookEntry');
const Exam = require('../models/Exam');
const ExamMark = require('../models/ExamMark');
const ca = require('./classAttendance');
const { getSettings } = require('./settings');

const t = mongoose.trusted;
const LEVELS = ['High', 'Watch', 'OK'];
const WATCH_ATTENDANCE_MARGIN = 5;
const WATCH_SCORE_MARGIN = 10;
const r1 = (n) => Math.round(n * 10) / 10;

/** Classes in a row the student must attend to climb back to the threshold (null when not short or not countable). */
function classesToRecover(counts, p) {
  const { num, den } = ca.ratioOf(counts, p);
  if (den <= 0 || (num / den) * 100 >= p.threshold) return 0;
  if (p.threshold >= 100) return null;
  return Math.ceil((p.threshold * den - 100 * num) / (100 - p.threshold));
}

function judge({ attendance, coursework, average }, p, passing) {
  const reasons = [];
  let score = 0;
  const flag = (serious, text) => { reasons.push({ serious, text }); score += serious ? 2 : 1; };
  if (attendance.percent !== null) {
    if (attendance.percent < p.threshold) flag(true, `Attendance ${attendance.percent}% is below the required ${p.threshold}%`);
    else if (attendance.percent < p.threshold + WATCH_ATTENDANCE_MARGIN) flag(false, `Attendance ${attendance.percent}% is close to the ${p.threshold}% limit`);
  }
  if (coursework.missed >= 2) flag(true, `Missed ${coursework.missed} of ${coursework.due} due assignments`);
  else if (coursework.missed === 1) flag(false, `Missed 1 of ${coursework.due} due assignments`);
  if (average !== null) {
    if (average < passing) flag(true, `Average score ${average}% is below the passing ${passing}%`);
    else if (average < passing + WATCH_SCORE_MARGIN) flag(false, `Average score ${average}% is close to the passing ${passing}%`);
  }
  const level = reasons.some((x) => x.serious) ? 'High' : reasons.length ? 'Watch' : 'OK';
  return { level, riskScore: score, reasons };
}

/**
 * Risk rows for live offerings. offerings: lean CourseOffering docs. Options: studentIds (only these students).
 * Returns { policy, passing, rows: [{ offeringId, studentId, attendance, coursework, scores, average, level, riskScore, reasons }] }.
 */
async function riskFor(offerings, { studentIds = null } = {}) {
  const offIds = offerings.map((o) => String(o._id));
  const enrQ = { offeringId: t({ $in: offIds }), status: 'Enrolled' };
  if (studentIds) enrQ.studentId = t({ $in: studentIds.map(String) });
  const [settings, enrollments] = await Promise.all([
    getSettings(),
    offIds.length ? CourseEnrollment.find(enrQ).select('offeringId studentId').lean() : [],
  ]);
  const p = ca.policyOf(settings);
  const passing = settings.passingPercent ?? 50;
  if (!offIds.length) return { policy: p, passing, rows: [] };
  const students = [...new Set(enrollments.map((e) => String(e.studentId)))];
  if (!students.length) return { policy: p, passing, rows: [] };
  const pairKey = (sid, oid) => `${sid}|${oid}`;
  const enrolledPair = new Set(enrollments.map((e) => pairKey(e.studentId, e.offeringId)));

  const now = new Date();
  const [entries, targets, exams] = await Promise.all([
    ca.entriesFor(offIds, { studentIds: students }),
    ca.lmsTargets(offIds),
    Exam.find({ offeringId: t({ $in: offIds }), marksStatus: 'Published' }).select('offeringId totalMarks').lean(),
  ]);
  const courseIds = [...targets.keys()];
  const [assignments, quizRows, marks] = await Promise.all([
    courseIds.length ? Assignment.find({ courseId: t({ $in: courseIds }), dueAt: t({ $lte: now }) }).select('courseId totalMarks targetOfferingIds').lean() : [],
    courseIds.length ? GradebookEntry.find({ courseId: t({ $in: courseIds }), studentId: t({ $in: students }) }).select('courseId studentId score').lean() : [],
    exams.length ? ExamMark.find({ examId: t({ $in: exams.map((e) => e._id) }), studentId: t({ $in: students }) }).select('examId offeringId studentId marks absent').lean() : [],
  ]);
  const subs = assignments.length
    ? await Submission.find({ assignmentId: t({ $in: assignments.map((a) => a._id) }), studentId: t({ $in: students }) }).select('assignmentId studentId status marks').lean()
    : [];

  const attendanceOf = ca.summarize(entries, (e) => pairKey(e.studentId, e.offeringId));
  const subOf = new Map(subs.map((s) => [`${s.assignmentId}|${s.studentId}`, s]));
  const examById = new Map(exams.map((e) => [String(e._id), e]));

  // Per pair: list of item percents and coursework counts.
  const items = new Map();
  const cw = new Map();
  const push = (k, kind, v) => { if (!items.has(k)) items.set(k, { assignment: [], quiz: [], exam: [] }); items.get(k)[kind].push(v); };

  const offsOfCourse = (courseId) => targets.get(String(courseId)) || [];
  const studentsOf = new Map();
  for (const e of enrollments) {
    const sid = String(e.studentId);
    const oid = String(e.offeringId);
    cw.set(pairKey(sid, oid), { due: 0, submitted: 0, missed: 0 });
    if (!studentsOf.has(oid)) studentsOf.set(oid, []);
    studentsOf.get(oid).push(sid);
  }
  for (const a of assignments) {
    const targeted = (a.targetOfferingIds || []).map(String);
    for (const oid of offsOfCourse(a.courseId)) {
      if (targeted.length && !targeted.includes(oid)) continue;
      for (const sid of studentsOf.get(oid) || []) {
        const k = pairKey(sid, oid);
        const c = cw.get(k);
        c.due += 1;
        const s = subOf.get(`${a._id}|${sid}`);
        if (!s) { c.missed += 1; continue; }
        c.submitted += 1;
        if (s.status === 'Graded' && s.marks != null) push(k, 'assignment', (s.marks / a.totalMarks) * 100);
      }
    }
  }
  for (const q of quizRows) {
    for (const oid of offsOfCourse(q.courseId)) {
      const k = pairKey(q.studentId, oid);
      if (enrolledPair.has(k)) push(k, 'quiz', q.score);
    }
  }
  for (const m of marks) {
    const ex = examById.get(String(m.examId));
    const k = pairKey(m.studentId, m.offeringId);
    if (!ex || !enrolledPair.has(k)) continue;
    if (m.absent) push(k, 'exam', 0);
    else if (m.marks != null) push(k, 'exam', (m.marks / ex.totalMarks) * 100);
  }

  const mean = (xs) => (xs.length ? r1(xs.reduce((n, x) => n + x, 0) / xs.length) : null);
  const rows = enrollments.map((e) => {
    const sid = String(e.studentId);
    const oid = String(e.offeringId);
    const k = pairKey(sid, oid);
    const counts = attendanceOf.get(k) || ca.emptyCounts();
    const attendance = { ...ca.withPercent(counts, p), recoverIn: classesToRecover(counts, p) };
    const it = items.get(k) || { assignment: [], quiz: [], exam: [] };
    const scores = { assignment: mean(it.assignment), quiz: mean(it.quiz), exam: mean(it.exam), items: it.assignment.length + it.quiz.length + it.exam.length };
    const average = mean([...it.assignment, ...it.quiz, ...it.exam]);
    const coursework = cw.get(k);
    return { offeringId: oid, studentId: sid, attendance, coursework, scores, average, ...judge({ attendance, coursework, average }, p, passing) };
  });
  return { policy: p, passing, rows };
}

/** The worst level in a list of rows ('OK' when empty). */
const worstLevel = (rows) => LEVELS.find((l) => rows.some((r) => r.level === l)) || 'OK';

module.exports = { riskFor, worstLevel, judge, classesToRecover, LEVELS };
