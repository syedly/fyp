/**
 * Results: weighted course totals, letter grades, GPA / CGPA and transcripts.
 *
 * - Course percentage = Σ over the offering's exams of (marks / totalMarks) × weightage. Absent = 0.
 * - Grade = the highest grading-scale row whose minPercent ≤ percentage (System Settings, default HEC 4.0 scale).
 * - Semester GPA = Σ(gradePoints × creditHours) / Σ creditHours of that semester's published results.
 * - CGPA = the same over all semesters, counting a repeated course only once (its latest result).
 */
const mongoose = require('mongoose');
const Exam = require('../models/Exam');
const ExamMark = require('../models/ExamMark');
const CourseResult = require('../models/CourseResult');
const CourseOffering = require('../models/CourseOffering');
const CourseEnrollment = require('../models/CourseEnrollment');
const Semester = require('../models/Semester');
const User = require('../models/User');
const { getSettings } = require('./settings');

const round2 = (n) => Math.round(n * 100) / 100;

function gradeFor(percent, scale) {
  const rows = [...scale].sort((a, b) => b.minPercent - a.minPercent);
  return rows.find((r) => percent >= r.minPercent) || rows[rows.length - 1];
}

/** Students currently enrolled in an offering (Enrolled or Completed). */
async function offeringStudents(offeringId) {
  const enr = await CourseEnrollment.find({ offeringId, status: mongoose.trusted({ $in: ['Enrolled', 'Completed'] }) })
    .populate('studentId', 'name email').populate('sectionId', 'name').lean();
  return enr.filter((e) => e.studentId).map((e) => ({ _id: e.studentId._id, name: e.studentId.name, email: e.studentId.email, section: e.sectionId?.name || '' }));
}

/** What publishing the offering's result would produce, plus anything that blocks it. */
async function previewOfferingResults(offeringId) {
  const offering = await CourseOffering.findById(offeringId).populate('catalogCourseId', 'code title creditHours').lean();
  if (!offering) return null;
  const [settings, exams, students] = await Promise.all([
    getSettings(),
    Exam.find({ offeringId }).sort({ startsAt: 1 }).lean(),
    offeringStudents(offeringId),
  ]);
  const marks = await ExamMark.find({ offeringId }).lean();
  const markOf = new Map(marks.map((m) => [`${m.examId}:${m.studentId}`, m]));

  const weightTotal = round2(exams.reduce((n, e) => n + e.weightage, 0));
  const problems = [];
  if (!exams.length) problems.push('No exams are scheduled for this offering.');
  if (exams.length && weightTotal !== 100) problems.push(`Exam weightages add up to ${weightTotal}%, not 100%.`);
  const unpublished = exams.filter((e) => e.marksStatus !== 'Published');
  if (unpublished.length) problems.push(`Marks not yet published for: ${unpublished.map((e) => e.title).join(', ')}.`);
  if (!students.length) problems.push('No students are enrolled.');

  const rows = students.map((st) => {
    let percent = 0;
    const missing = [];
    const breakdown = exams.map((e) => {
      const m = markOf.get(`${e._id}:${st._id}`);
      const got = m?.absent ? 0 : m?.marks;
      if (got == null) missing.push(e.title);
      percent += ((got || 0) / e.totalMarks) * e.weightage;
      return { examId: e._id, title: e.title, type: e.type, marks: got ?? null, totalMarks: e.totalMarks, weightage: e.weightage, absent: !!m?.absent };
    });
    const percentage = round2(percent);
    const g = gradeFor(percentage, settings.gradingScale);
    return { student: st, breakdown, percentage, grade: g.grade, gradePoints: g.gradePoints, passed: percentage >= settings.passingPercent && g.gradePoints > 0, missing };
  });

  const published = await CourseResult.countDocuments({ offeringId });
  return {
    offering: {
      _id: offering._id, offeringId: offering.offeringId, code: offering.catalogCourseId?.code, title: offering.catalogCourseId?.title,
      creditHours: offering.catalogCourseId?.creditHours || 0, semesterId: offering.semesterId, teacherId: offering.teacherId,
    },
    exams: exams.map((e) => ({ _id: e._id, title: e.title, type: e.type, totalMarks: e.totalMarks, weightage: e.weightage, marksStatus: e.marksStatus })),
    weightTotal, problems, ready: problems.length === 0, rows, publishedCount: published,
  };
}

/** Stores the offering's results (recomputing any earlier publication). Throws 400 RESULTS_NOT_READY if blocked. */
async function publishOfferingResults(offeringId, adminId) {
  const preview = await previewOfferingResults(offeringId);
  if (!preview) { const e = new Error('Offering not found'); e.status = 404; throw e; }
  if (!preview.ready) {
    const e = new Error(`Results cannot be published yet: ${preview.problems.join(' ')}`);
    e.status = 400; e.code = 'RESULTS_NOT_READY'; throw e;
  }
  const off = await CourseOffering.findById(offeringId).select('catalogCourseId semesterId').lean();
  const now = new Date();
  await Promise.all(preview.rows.map((r) => CourseResult.findOneAndUpdate(
    { offeringId, studentId: r.student._id },
    {
      $set: {
        semesterId: off.semesterId, catalogCourseId: off.catalogCourseId, courseCode: preview.offering.code, courseTitle: preview.offering.title,
        creditHours: preview.offering.creditHours, percentage: r.percentage, grade: r.grade, gradePoints: r.gradePoints, passed: r.passed,
        breakdown: r.breakdown, publishedAt: now, publishedBy: adminId,
      },
    },
    { upsert: true, returnDocument: 'after', runValidators: true },
  )));
  // Results of students who have since left the offering are withdrawn.
  await CourseResult.deleteMany({ offeringId, studentId: mongoose.trusted({ $nin: preview.rows.map((r) => r.student._id) }) });
  return { published: preview.rows.length };
}

const gpaOf = (rows) => {
  const credits = rows.reduce((n, r) => n + r.creditHours, 0);
  return credits ? round2(rows.reduce((n, r) => n + r.gradePoints * r.creditHours, 0) / credits) : null;
};

/** A student's transcript: published results grouped by semester with GPA, and CGPA. */
async function transcriptFor(studentId) {
  const [student, rawResults, settings, requests] = await Promise.all([
    User.findById(studentId).select('name email role rollNumber').lean(),
    CourseResult.find({ studentId }).lean(),
    getSettings(),
    require('../models/ImprovementRequest').find({ studentId, status: 'Completed' }).lean(),
  ]);
  if (!student || student.role !== 'Student') return null;
  // Improvement exams: the original result is kept; the counted one follows the university policy (best / latest).
  const imp = require('./improvements');
  const policy = imp.policyOf(settings);
  const results = rawResults.map((r) => {
    const attempts = imp.attemptsOf(r, requests.filter((q) => String(q.resultId) === String(r._id)));
    if (attempts.length === 1) return r;
    const used = imp.countedAttempt(attempts, policy.resultPolicy);
    return { ...r, percentage: used.percentage, grade: used.grade, gradePoints: used.gradePoints, passed: used.passed, attempts, improved: used.attempt > 0, countedAttempt: used.attempt };
  });
  // No results yet (most current students): skip the extra round trip.
  const semesters = results.length ? await Semester.find({ _id: mongoose.trusted({ $in: [...new Set(results.map((r) => String(r.semesterId)))] }) })
    .select('name startDate').lean() : [];
  const semById = Object.fromEntries(semesters.map((s) => [String(s._id), s]));
  const groups = {};
  for (const r of results) (groups[String(r.semesterId)] ||= []).push(r);
  const ordered = Object.entries(groups).sort(([a], [b]) => new Date(semById[a]?.startDate || 0) - new Date(semById[b]?.startDate || 0));

  // Latest result per catalog course for CGPA (a repeated course counts once).
  const latest = new Map();
  for (const [semId, rows] of ordered) for (const r of rows) latest.set(String(r.catalogCourseId), { ...r, _semStart: semById[semId]?.startDate });
  const counted = [...latest.values()];

  let running = [];
  const semesterRows = ordered.map(([semId, rows]) => {
    running = running.filter((r) => !rows.some((x) => String(x.catalogCourseId) === String(r.catalogCourseId))).concat(rows);
    return {
      semesterId: semId,
      name: semById[semId]?.name || 'Semester',
      startDate: semById[semId]?.startDate,
      courses: rows.sort((a, b) => String(a.courseCode).localeCompare(String(b.courseCode))).map((r) => ({
        offeringId: r.offeringId, code: r.courseCode, title: r.courseTitle, creditHours: r.creditHours, percentage: r.percentage,
        grade: r.grade, gradePoints: r.gradePoints, passed: r.passed, publishedAt: r.publishedAt,
        ...(r.attempts ? { attempts: r.attempts, improved: r.improved, countedAttempt: r.countedAttempt } : {}),
      })),
      creditsAttempted: rows.reduce((n, r) => n + r.creditHours, 0),
      creditsEarned: rows.filter((r) => r.passed).reduce((n, r) => n + r.creditHours, 0),
      gpa: gpaOf(rows),
      cgpaToDate: gpaOf(running),
    };
  });

  return {
    student: { _id: student._id, name: student.name, email: student.email, rollNumber: student.rollNumber || '' },
    improvementPolicy: { resultPolicy: policy.resultPolicy },
    university: { name: settings.universityName, shortName: settings.universityShortName, address: settings.address },
    gradingScale: settings.gradingScale,
    semesters: semesterRows,
    cgpa: gpaOf(counted),
    creditsEarned: counted.filter((r) => r.passed).reduce((n, r) => n + r.creditHours, 0),
    generatedAt: new Date(),
  };
}

module.exports = { gradeFor, previewOfferingResults, publishOfferingResults, transcriptFor, offeringStudents, round2 };
