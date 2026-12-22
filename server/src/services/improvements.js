/**
 * Improvement subjects: eligibility, the attempts of a subject and which attempt counts.
 * Policy (SystemSetting.improvementPolicy): enabled, maxAttempts (improvement attempts per subject, default 1),
 * resultPolicy 'best' | 'latest', maxEligibleGradePoints (only subjects graded below it can be improved).
 */
const mongoose = require('mongoose');
const CourseResult = require('../models/CourseResult');
const ImprovementRequest = require('../models/ImprovementRequest');
const ExamSchedule = require('../models/ExamSchedule');
const Semester = require('../models/Semester');
const User = require('../models/User');
const examSvc = require('./examSchedules');
const { getSettings } = require('./settings');

const t = mongoose.trusted;
const fail = (status, code, message) => Object.assign(new Error(message), { status, code });
const DEFAULT_POLICY = { enabled: true, maxAttempts: 1, resultPolicy: 'best', maxEligibleGradePoints: 3.5 };
const policyOf = (settings) => ({ ...DEFAULT_POLICY, ...(settings?.improvementPolicy || {}) });

/** The original plus its completed improvement attempts, oldest first. */
function attemptsOf(result, requests) {
  const first = { attempt: 0, kind: 'Original', percentage: result.percentage, grade: result.grade, gradePoints: result.gradePoints, passed: result.passed, at: result.publishedAt };
  const more = requests.filter((r) => r.status === 'Completed' && r.result?.grade)
    .sort((a, b) => a.attemptNo - b.attemptNo)
    .map((r) => ({ attempt: r.attemptNo, kind: 'Improvement', percentage: r.result.percentage, grade: r.result.grade, gradePoints: r.result.gradePoints, passed: r.result.passed, at: r.result.recordedAt, requestId: r._id }));
  return [first, ...more];
}

/** Which attempt counts: the best grade points (ties keep the earlier one), or the latest. */
function countedAttempt(attempts, resultPolicy) {
  if (resultPolicy === 'latest') return attempts[attempts.length - 1];
  return attempts.reduce((best, a) => (a.gradePoints > best.gradePoints ? a : best), attempts[0]);
}

/** Improvement exam schedules that apply to this student and have not finished (the request window). */
async function openSchedulesFor(student) {
  const rows = await examSvc.visibleFor(student, { type: 'Improvement' });
  return rows.filter((s) => ['Upcoming', 'Ongoing'].includes(examSvc.phaseOf(s)));
}

/** Subjects a student may ask to improve, each with why not (when they cannot). */
async function eligibleFor(studentId) {
  const [student, settings] = await Promise.all([User.findById(studentId).select('role sectionId programId').lean(), getSettings()]);
  const policy = policyOf(settings);
  const [results, requests, schedules] = await Promise.all([
    CourseResult.find({ studentId }).lean(),
    ImprovementRequest.find({ studentId }).lean(),
    openSchedulesFor({ ...student, _id: studentId }),
  ]);
  const schedule = schedules[0] || null;
  const items = results.map((r) => {
    const mine = requests.filter((q) => q.resultId.equals(r._id));
    const used = mine.filter((q) => ['Pending', 'Approved', 'Completed'].includes(q.status)).length;
    const open = mine.find((q) => ['Pending', 'Approved'].includes(q.status));
    let reason = '';
    if (!policy.enabled) reason = 'Improvement exams are switched off';
    else if (!r.passed) reason = 'Failed subjects are repeated, not improved';
    else if (r.gradePoints >= policy.maxEligibleGradePoints) reason = `Only subjects below ${policy.maxEligibleGradePoints} grade points can be improved`;
    else if (open) reason = `Request ${open.status.toLowerCase()}`;
    else if (used >= policy.maxAttempts) reason = `Maximum improvement attempts reached (${policy.maxAttempts})`;
    else if (!schedule) reason = 'No improvement exam is scheduled for you right now';
    return {
      resultId: r._id, offeringId: r.offeringId, code: r.courseCode, title: r.courseTitle, creditHours: r.creditHours,
      percentage: r.percentage, grade: r.grade, gradePoints: r.gradePoints, attemptsUsed: used,
      eligible: !reason, reason, request: open ? { _id: open._id, status: open.status } : null,
    };
  }).sort((a, b) => String(a.code).localeCompare(String(b.code)));
  return { policy, schedule: schedule && { _id: schedule._id, title: schedule.title, startDate: schedule.startDate, endDate: schedule.endDate, term: schedule.sessionId?.name }, items };
}

/** Student submits a request for one subject. Returns the created request. */
async function submit(studentId, resultId) {
  const { items, schedule } = await eligibleFor(studentId);
  const item = items.find((i) => String(i.resultId) === String(resultId));
  if (!item) throw fail(404, 'NOT_FOUND', 'That subject is not in your results');
  if (!item.eligible) throw fail(409, 'NOT_ELIGIBLE', item.reason);
  const [result, student] = await Promise.all([CourseResult.findById(resultId).lean(), User.findById(studentId).select('rollNumber programId').lean()]);
  const sched = await ExamSchedule.findById(schedule._id).lean();
  const sem = await Semester.findById(result.semesterId).select('name sessionId').lean();
  try {
    return await ImprovementRequest.create({
      studentId, rollNumber: student.rollNumber || '', programId: student.programId || null, resultId: result._id, offeringId: result.offeringId, catalogCourseId: result.catalogCourseId,
      courseCode: result.courseCode, courseTitle: result.courseTitle, creditHours: result.creditHours,
      original: { percentage: result.percentage, grade: result.grade, gradePoints: result.gradePoints, passed: result.passed, semesterName: sem?.name || '' },
      originalSessionId: sem?.sessionId || null, improvementSessionId: sched.sessionId, scheduleId: sched._id, attemptNo: item.attemptsUsed + 1,
    });
  } catch (err) {
    if (err.code === 11000) throw fail(409, 'DUPLICATE', 'You already have an open request for this subject');
    throw err;
  }
}

/** Exam office records the improvement exam result. `grading` is the settings' scale and passing percent. */
async function recordResult(request, { marks, totalMarks, percentage }, by) {
  if (request.status !== 'Approved') throw fail(409, 'INVALID_STATE', 'Only an approved request can get a result');
  const settings = await getSettings();
  const { gradeFor, round2 } = require('./results');
  let pct = percentage;
  if (pct == null || pct === '') {
    if (!(Number(totalMarks) > 0) || marks == null || Number(marks) < 0 || Number(marks) > Number(totalMarks)) throw fail(400, 'VALIDATION_ERROR', 'Enter marks between 0 and the total marks');
    pct = (Number(marks) / Number(totalMarks)) * 100;
  }
  pct = round2(Number(pct));
  if (!(pct >= 0 && pct <= 100)) throw fail(400, 'VALIDATION_ERROR', 'The percentage must be between 0 and 100');
  const g = gradeFor(pct, settings.gradingScale);
  const passed = pct >= settings.passingPercent && g.gradePoints > 0;
  request.result = { marks: marks ?? null, totalMarks: totalMarks ?? null, percentage: pct, grade: g.grade, gradePoints: g.gradePoints, passed, recordedBy: by, recordedAt: new Date() };
  request.status = 'Completed';
  const policy = policyOf(settings);
  const orig = { gradePoints: request.original.gradePoints };
  request.finalStatus = g.gradePoints > orig.gradePoints ? 'Improved' : 'NotImproved';
  await request.save();
  return { request, policy };
}

module.exports = { policyOf, attemptsOf, countedAttempt, eligibleFor, submit, recordResult, openSchedulesFor };
