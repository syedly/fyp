/**
 * GPA planner (what-if) for the signed-in student. Mounted at /api/gpa.
 * Uses only the student's own transcript and their own current (Enrolled, live) course offerings.
 */
const mongoose = require('mongoose');
const CourseEnrollment = require('../models/CourseEnrollment');
const CourseOffering = require('../models/CourseOffering');
const { transcriptFor, gradeFor } = require('../services/results');
const { riskFor } = require('../services/riskSignals');
const { whatIf, countedResults } = require('../services/gpaPlanner');
const { getSettings } = require('../services/settings');

const t = mongoose.trusted;
const LIVE = ['Planned', 'Active'];

async function currentCourses(studentId) {
  const ids = await CourseEnrollment.find({ studentId, status: 'Enrolled' }).distinct('offeringId');
  return CourseOffering.find({ _id: t({ $in: ids }), status: t({ $in: LIVE }) })
    .populate('catalogCourseId', 'code title creditHours').populate('semesterId', 'name').sort({ offeringId: 1 }).lean();
}

async function planner(req, res, next) {
  try {
    const me = req.user.sub;
    const [settings, transcript, offerings] = await Promise.all([getSettings(), transcriptFor(me), currentCourses(me)]);
    if (!transcript) return res.status(404).json({ error: 'Student not found' });
    const { rows } = await riskFor(offerings, { studentIds: [me] });
    const avgOf = new Map(rows.map((r) => [r.offeringId, r.average]));
    const previous = new Map(countedResults(transcript).map((r) => [r.code, r]));
    const lastGrade = new Map();
    for (const s of transcript.semesters) for (const c of s.courses) lastGrade.set(c.code, c.grade);
    const scale = [...settings.gradingScale].sort((a, b) => b.gradePoints - a.gradePoints);
    res.json({
      scale, passingPercent: settings.passingPercent,
      currentCgpa: transcript.cgpa, creditsEarned: transcript.creditsEarned,
      semesters: transcript.semesters.map((s) => ({ name: s.name, gpa: s.gpa, cgpaToDate: s.cgpaToDate, credits: s.creditsAttempted })),
      courses: offerings.map((o) => {
        const code = o.catalogCourseId?.code || '';
        const average = avgOf.get(String(o._id)) ?? null;
        return {
          offeringId: o._id, code, title: o.catalogCourseId?.title || '', creditHours: o.catalogCourseId?.creditHours || 0, semester: o.semesterId?.name || '',
          average, suggestedGrade: average === null ? null : gradeFor(average, scale).grade,
          previous: previous.has(code) ? { grade: lastGrade.get(code) } : null,
        };
      }),
    });
  } catch (err) { next(err); }
}

/** POST { grades: [{ offeringId, grade }], targetCgpa? } → the GPA / CGPA those grades would give. */
async function calculate(req, res, next) {
  try {
    const me = req.user.sub;
    const [settings, transcript, offerings] = await Promise.all([getSettings(), transcriptFor(me), currentCourses(me)]);
    if (!transcript) return res.status(404).json({ error: 'Student not found' });
    const scaleGrades = new Set(settings.gradingScale.map((g) => g.grade));
    const byId = new Map(offerings.map((o) => [String(o._id), o]));
    const planned = [];
    for (const g of req.body.grades || []) {
      const o = byId.get(String(g.offeringId));
      if (!o) return res.status(404).json({ error: 'Plan grades only for your own current courses' });
      if (!scaleGrades.has(g.grade)) return res.status(400).json({ error: `Grade "${g.grade}" is not on the university grading scale`, code: 'VALIDATION_ERROR' });
      planned.push({ code: o.catalogCourseId?.code || String(o._id), creditHours: o.catalogCourseId?.creditHours || 0, grade: g.grade });
    }
    // The target is planned over every current course (grades the student left out are still taken this term).
    const all = offerings.map((o) => ({ code: o.catalogCourseId?.code || String(o._id), creditHours: o.catalogCourseId?.creditHours || 0 }));
    const result = whatIf(transcript, planned, settings.gradingScale);
    const target = req.body.targetCgpa !== undefined && req.body.targetCgpa !== null && req.body.targetCgpa !== ''
      ? whatIf(transcript, all.map((c) => ({ ...c, grade: null })), settings.gradingScale, Number(req.body.targetCgpa)).target : null;
    res.json({ ...result, target });
  } catch (err) { next(err); }
}

module.exports = { planner, calculate };
