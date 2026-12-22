/**
 * Examination module.
 * - Examination office (permissions exam.*): schedule exams per offering, review submitted marks (return with
 *   remarks or publish), publish an offering's final result, manage the grading policy, view/print transcripts.
 * - Teacher: enters marks only for exams of offerings allocated to them (CourseOffering.teacherId), then submits.
 * - Student: sees the schedule of their enrolled offerings and only PUBLISHED marks and results.
 */
const mongoose = require('mongoose');
const Exam = require('../models/Exam');
const ExamMark = require('../models/ExamMark');
const CourseResult = require('../models/CourseResult');
const CourseOffering = require('../models/CourseOffering');
const CourseEnrollment = require('../models/CourseEnrollment');
const SystemSetting = require('../models/SystemSetting');
const User = require('../models/User');
const { getSettings } = require('../services/settings');
const { previewOfferingResults, publishOfferingResults, transcriptFor, offeringStudents } = require('../services/results');
const { sendTranscriptPdf } = require('../services/transcriptPdf');

const t = (v) => mongoose.trusted(v);
const fail = (res, status, error, code) => res.status(status).json({ error, ...(code ? { code } : {}) });
const sectionsOf = (o) => (o.sectionIds?.length ? o.sectionIds : [o.sectionId]).filter(Boolean).map(String);

const OFFERING_POPULATE = {
  path: 'offeringId',
  select: 'offeringId catalogCourseId teacherId sectionId sectionIds semesterId',
  populate: [
    { path: 'catalogCourseId', select: 'code title creditHours' },
    { path: 'teacherId', select: 'name email' },
    { path: 'sectionIds', select: 'name' },
    { path: 'sectionId', select: 'name' },
  ],
};

function examView(e) {
  const o = e.offeringId || {};
  return {
    ...e,
    course: o.catalogCourseId ? `${o.catalogCourseId.code} ${o.catalogCourseId.title}` : '',
    courseCode: o.catalogCourseId?.code,
    teacher: o.teacherId?.name || '',
    sections: (o.sectionIds?.length ? o.sectionIds : [o.sectionId]).filter(Boolean).map((s) => s.name),
  };
}

/* ───────────────────────── Schedule (Examination office) ───────────────────────── */

// Room and section clashes: no two exams overlap in one room, and no section sits two exams at once.
async function findClash({ examId, offering, startsAt, endsAt, room }) {
  const overlapping = await Exam.find({
    _id: t({ $ne: examId || new mongoose.Types.ObjectId() }),
    startsAt: t({ $lt: endsAt }),
    endsAt: t({ $gt: startsAt }),
  }).populate('offeringId', 'offeringId sectionId sectionIds mergedClassId').lean();
  const mySections = sectionsOf(offering);
  const myMerge = offering.mergedClassId ? String(offering.mergedClassId._id || offering.mergedClassId) : null;
  for (const e of overlapping) {
    // Offerings of one merged class sit their paper together (same room, same time).
    if (myMerge && String(e.offeringId?.mergedClassId || '') === myMerge && String(e.offeringId?._id) !== String(offering._id)) continue;
    if (room && e.room && e.room.trim().toLowerCase() === room.trim().toLowerCase()) {
      return { code: 'ROOM_CLASH', error: `Room ${room} already has "${e.title}" (${e.offeringId?.offeringId}) at that time` };
    }
    if (String(e.offeringId?._id) === String(offering._id) || sectionsOf(e.offeringId || {}).some((s) => mySections.includes(s))) {
      return { code: 'SECTION_CLASH', error: `These students already have "${e.title}" (${e.offeringId?.offeringId}) at that time` };
    }
  }
  return null;
}

async function listExams(req, res, next) {
  try {
    const q = {};
    for (const k of ['offeringId', 'semesterId', 'marksStatus', 'type']) if (req.query[k]) q[k] = req.query[k];
    if (req.query.from || req.query.to) {
      q.startsAt = t({ ...(req.query.from ? { $gte: new Date(req.query.from) } : {}), ...(req.query.to ? { $lte: new Date(req.query.to) } : {}) });
    }
    const items = await Exam.find(q).populate(OFFERING_POPULATE).sort({ startsAt: 1 }).lean();
    const counts = await ExamMark.aggregate([
      { $match: { examId: { $in: items.map((e) => e._id) } } },
      { $group: { _id: '$examId', entered: { $sum: { $cond: [{ $or: ['$absent', { $ne: ['$marks', null] }] }, 1, 0] } } } },
    ]);
    const byExam = Object.fromEntries(counts.map((c) => [String(c._id), c.entered]));
    res.json({ items: items.map((e) => ({ ...examView(e), marksEntered: byExam[String(e._id)] || 0 })) });
  } catch (err) { next(err); }
}

async function createExam(req, res, next) {
  try {
    const offering = await CourseOffering.findById(req.body.offeringId).lean();
    if (!offering) return fail(res, 400, 'Offering not found', 'VALIDATION_ERROR');
    if (['Cancelled', 'Archived'].includes(offering.status)) return fail(res, 400, 'This offering is cancelled or archived', 'VALIDATION_ERROR');
    const startsAt = new Date(req.body.startsAt);
    const endsAt = new Date(startsAt.getTime() + req.body.durationMinutes * 60000);
    const clash = await findClash({ offering, startsAt, endsAt, room: req.body.room });
    if (clash) return fail(res, 409, clash.error, clash.code);
    const exam = await Exam.create({
      offeringId: offering._id, semesterId: offering.semesterId, type: req.body.type, title: req.body.title || `${req.body.type} exam`,
      startsAt, durationMinutes: req.body.durationMinutes, endsAt, room: req.body.room || '', totalMarks: req.body.totalMarks,
      weightage: req.body.weightage, instructions: req.body.instructions || '', createdBy: req.user.sub,
    });
    res.status(201).json({ item: examView(await Exam.findById(exam._id).populate(OFFERING_POPULATE).lean()) });
  } catch (err) { next(err); }
}

async function updateExam(req, res, next) {
  try {
    const exam = await Exam.findById(req.params.id);
    if (!exam) return fail(res, 404, 'Exam not found');
    const b = req.body;
    if (exam.marksStatus === 'Published' && ['totalMarks', 'weightage', 'type'].some((k) => b[k] !== undefined && String(b[k]) !== String(exam[k]))) {
      return fail(res, 409, 'Marks for this exam are published; its marks, weightage and type can no longer change', 'EXAM_LOCKED');
    }
    for (const k of ['type', 'title', 'room', 'totalMarks', 'weightage', 'instructions']) if (b[k] !== undefined) exam[k] = b[k];
    if (b.startsAt !== undefined) exam.startsAt = new Date(b.startsAt);
    if (b.durationMinutes !== undefined) exam.durationMinutes = b.durationMinutes;
    exam.endsAt = new Date(exam.startsAt.getTime() + exam.durationMinutes * 60000);
    if (b.totalMarks !== undefined && (await ExamMark.exists({ examId: exam._id, marks: t({ $gt: exam.totalMarks }) }))) {
      return fail(res, 400, 'Some entered marks are above the new total', 'VALIDATION_ERROR');
    }
    const offering = await CourseOffering.findById(exam.offeringId).lean();
    const clash = await findClash({ examId: exam._id, offering, startsAt: exam.startsAt, endsAt: exam.endsAt, room: exam.room });
    if (clash) return fail(res, 409, clash.error, clash.code);
    await exam.save();
    res.json({ item: examView(await Exam.findById(exam._id).populate(OFFERING_POPULATE).lean()) });
  } catch (err) { next(err); }
}

async function deleteExam(req, res, next) {
  try {
    const exam = await Exam.findById(req.params.id);
    if (!exam) return fail(res, 404, 'Exam not found');
    if (await ExamMark.exists({ examId: exam._id })) return fail(res, 409, 'Marks have been entered for this exam; it cannot be deleted', 'EXAM_HAS_MARKS');
    await exam.deleteOne();
    res.json({ success: true });
  } catch (err) { next(err); }
}

/* ───────────────────────── Marks review (Examination office) ───────────────────────── */

async function marksSheet(exam) {
  const [students, marks] = await Promise.all([offeringStudents(exam.offeringId._id || exam.offeringId), ExamMark.find({ examId: exam._id }).lean()]);
  const byStudent = Object.fromEntries(marks.map((m) => [String(m.studentId), m]));
  return students.map((s) => {
    const m = byStudent[String(s._id)];
    return { student: s, marks: m?.marks ?? null, absent: !!m?.absent };
  });
}

async function examMarksForOffice(req, res, next) {
  try {
    const exam = await Exam.findById(req.params.id).populate(OFFERING_POPULATE).lean();
    if (!exam) return fail(res, 404, 'Exam not found');
    const rows = await marksSheet(exam);
    const scored = rows.filter((r) => r.marks != null);
    res.json({
      exam: examView(exam), rows,
      stats: {
        students: rows.length, entered: rows.filter((r) => r.marks != null || r.absent).length, absent: rows.filter((r) => r.absent).length,
        average: scored.length ? Math.round((scored.reduce((n, r) => n + r.marks, 0) / scored.length) * 100) / 100 : null,
        highest: scored.length ? Math.max(...scored.map((r) => r.marks)) : null,
      },
    });
  } catch (err) { next(err); }
}

async function returnMarks(req, res, next) {
  try {
    const exam = await Exam.findById(req.params.id);
    if (!exam) return fail(res, 404, 'Exam not found');
    if (exam.marksStatus !== 'Submitted') return fail(res, 409, 'Only submitted marks can be returned', 'INVALID_STATE');
    exam.marksStatus = 'Draft';
    exam.reviewRemarks = req.body.remarks;
    await exam.save();
    res.json({ item: exam });
  } catch (err) { next(err); }
}

async function publishMarks(req, res, next) {
  try {
    const exam = await Exam.findById(req.params.id);
    if (!exam) return fail(res, 404, 'Exam not found');
    if (exam.marksStatus !== 'Submitted') return fail(res, 409, 'Marks must be submitted by the teacher before they are published', 'INVALID_STATE');
    exam.marksStatus = 'Published';
    exam.publishedAt = new Date();
    exam.publishedBy = req.user.sub;
    exam.reviewRemarks = '';
    await exam.save();
    res.json({ item: exam });
  } catch (err) { next(err); }
}

/* ───────────────────────── Final results (Examination office) ───────────────────────── */

async function resultsOverview(req, res, next) {
  try {
    const q = { status: t({ $nin: ['Cancelled'] }) };
    if (req.query.semesterId) q.semesterId = req.query.semesterId;
    const offerings = await CourseOffering.find(q).select('offeringId catalogCourseId teacherId semesterId sectionId sectionIds')
      .populate('catalogCourseId', 'code title creditHours').populate('teacherId', 'name').populate('semesterId', 'name')
      .populate('sectionIds', 'name').populate('sectionId', 'name').sort({ createdAt: -1 }).lean();
    const ids = offerings.map((o) => o._id);
    const [exams, published] = await Promise.all([
      Exam.find({ offeringId: t({ $in: ids }) }).select('offeringId weightage marksStatus').lean(),
      CourseResult.aggregate([{ $match: { offeringId: { $in: ids } } }, { $group: { _id: '$offeringId', n: { $sum: 1 }, at: { $max: '$publishedAt' } } }]),
    ]);
    const pubBy = Object.fromEntries(published.map((p) => [String(p._id), p]));
    res.json({
      items: offerings.map((o) => {
        const ex = exams.filter((e) => String(e.offeringId) === String(o._id));
        return {
          _id: o._id, offeringId: o.offeringId, course: o.catalogCourseId ? `${o.catalogCourseId.code} ${o.catalogCourseId.title}` : '',
          teacher: o.teacherId?.name || '', semester: o.semesterId?.name || '',
          sections: (o.sectionIds?.length ? o.sectionIds : [o.sectionId]).filter(Boolean).map((s) => s.name),
          exams: ex.length, weightTotal: Math.round(ex.reduce((n, e) => n + e.weightage, 0) * 100) / 100,
          examsPublished: ex.filter((e) => e.marksStatus === 'Published').length,
          resultsPublished: pubBy[String(o._id)]?.n || 0, publishedAt: pubBy[String(o._id)]?.at || null,
        };
      }),
    });
  } catch (err) { next(err); }
}

async function previewResults(req, res, next) {
  try {
    const preview = await previewOfferingResults(req.params.offeringId);
    if (!preview) return fail(res, 404, 'Offering not found');
    res.json(preview);
  } catch (err) { next(err); }
}

async function publishResults(req, res, next) {
  try {
    res.json(await publishOfferingResults(req.params.offeringId, req.user.sub));
  } catch (err) { next(err); }
}

/* ───────────────────────── Grading policy ───────────────────────── */

async function getGrading(req, res, next) {
  try {
    const s = await getSettings();
    res.json({ gradingScale: s.gradingScale, passingPercent: s.passingPercent });
  } catch (err) { next(err); }
}

async function updateGrading(req, res, next) {
  try {
    const scale = req.body.gradingScale.map((r) => ({ grade: r.grade.trim(), minPercent: Number(r.minPercent), gradePoints: Number(r.gradePoints) }))
      .sort((a, b) => b.minPercent - a.minPercent);
    const grades = scale.map((r) => r.grade.toUpperCase());
    if (new Set(grades).size !== grades.length) return fail(res, 400, 'Each grade may appear only once', 'VALIDATION_ERROR');
    if (new Set(scale.map((r) => r.minPercent)).size !== scale.length) return fail(res, 400, 'Two grades have the same minimum percentage', 'VALIDATION_ERROR');
    if (scale[scale.length - 1].minPercent !== 0) return fail(res, 400, 'The lowest grade must start at 0%', 'VALIDATION_ERROR');
    for (let i = 1; i < scale.length; i += 1) {
      if (scale[i].gradePoints > scale[i - 1].gradePoints) return fail(res, 400, 'Grade points must not rise as the percentage falls', 'VALIDATION_ERROR');
    }
    await getSettings();
    const update = { gradingScale: scale, updatedBy: req.user.sub };
    if (req.body.passingPercent !== undefined) update.passingPercent = req.body.passingPercent;
    const s = await SystemSetting.findOneAndUpdate({ key: 'global' }, { $set: update }, { returnDocument: 'after', runValidators: true }).lean();
    res.json({ gradingScale: s.gradingScale, passingPercent: s.passingPercent, note: 'Applies to results published from now on; republish an offering to recompute it.' });
  } catch (err) { next(err); }
}

/* ───────────────────────── Transcripts ───────────────────────── */

async function searchStudents(req, res, next) {
  try {
    const term = String(req.query.search || '').trim();
    const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const items = await User.find({ role: 'Student', ...(term ? { $or: t([{ name: re }, { email: re }]) } : {}) })
      .select('name email').sort({ name: 1 }).limit(30).lean();
    res.json({ items });
  } catch (err) { next(err); }
}

async function studentTranscript(req, res, next) {
  try {
    const tr = await transcriptFor(req.params.studentId);
    if (!tr) return fail(res, 404, 'Student not found');
    res.json({ transcript: tr });
  } catch (err) { next(err); }
}

async function studentTranscriptPdf(req, res, next) {
  try {
    const tr = await transcriptFor(req.params.studentId);
    if (!tr) return fail(res, 404, 'Student not found');
    sendTranscriptPdf(res, tr);
  } catch (err) { next(err); }
}

/* ───────────────────────── Teacher ───────────────────────── */

async function teacherOfferingIds(userId) {
  return (await CourseOffering.find({ teacherId: userId }).select('_id').lean()).map((o) => o._id);
}

async function teacherExams(req, res, next) {
  try {
    const ids = await teacherOfferingIds(req.user.sub);
    const items = await Exam.find({ offeringId: t({ $in: ids }) }).populate(OFFERING_POPULATE).sort({ startsAt: 1 }).lean();
    res.json({ items: items.map(examView) });
  } catch (err) { next(err); }
}

// The exam, if it belongs to an offering allocated to this teacher.
async function teacherExam(req, res) {
  const exam = await Exam.findById(req.params.id).populate(OFFERING_POPULATE);
  if (!exam) { fail(res, 404, 'Exam not found'); return null; }
  if (String(exam.offeringId?.teacherId?._id) !== req.user.sub) { fail(res, 403, 'This exam is not in one of your offerings', 'NOT_YOUR_OFFERING'); return null; }
  return exam;
}

async function teacherMarks(req, res, next) {
  try {
    const exam = await teacherExam(req, res);
    if (!exam) return;
    res.json({ exam: examView(exam.toObject()), rows: await marksSheet(exam), canEdit: exam.marksStatus === 'Draft' && exam.startsAt <= new Date() });
  } catch (err) { next(err); }
}

async function saveTeacherMarks(req, res, next) {
  try {
    const exam = await teacherExam(req, res);
    if (!exam) return;
    if (exam.marksStatus !== 'Draft') return fail(res, 409, `Marks are ${exam.marksStatus.toLowerCase()} and can no longer be changed`, 'MARKS_LOCKED');
    if (exam.startsAt > new Date()) return fail(res, 400, 'Marks can be entered once the exam has started', 'EXAM_NOT_HELD');

    const students = await offeringStudents(exam.offeringId._id);
    const enrolled = new Set(students.map((s) => String(s._id)));
    for (const row of req.body.marks) {
      if (!enrolled.has(String(row.studentId))) return fail(res, 400, 'A student in the list is not enrolled in this offering', 'VALIDATION_ERROR');
      if (row.marks != null && row.marks > exam.totalMarks) return fail(res, 400, `Marks must be between 0 and ${exam.totalMarks}`, 'VALIDATION_ERROR');
    }
    await Promise.all(req.body.marks.map((row) => ExamMark.findOneAndUpdate(
      { examId: exam._id, studentId: row.studentId },
      { $set: { offeringId: exam.offeringId._id, marks: row.absent ? null : (row.marks ?? null), absent: !!row.absent, enteredBy: req.user.sub } },
      { upsert: true, returnDocument: 'after', runValidators: true },
    )));

    if (req.body.submit) {
      const marks = await ExamMark.find({ examId: exam._id }).lean();
      const done = new Set(marks.filter((m) => m.absent || m.marks != null).map((m) => String(m.studentId)));
      const missing = students.filter((s) => !done.has(String(s._id)));
      if (missing.length) {
        return fail(res, 400, `Enter marks (or mark absent) for every student before submitting. Missing: ${missing.map((s) => s.name).join(', ')}`, 'MARKS_INCOMPLETE');
      }
      exam.marksStatus = 'Submitted';
      exam.submittedAt = new Date();
      exam.submittedBy = req.user.sub;
      await exam.save();
    }
    res.json({ exam: examView((await Exam.findById(exam._id).populate(OFFERING_POPULATE)).toObject()), rows: await marksSheet(exam), submitted: !!req.body.submit });
  } catch (err) { next(err); }
}

/* ───────────────────────── Student ───────────────────────── */

async function studentOfferingIds(userId) {
  return (await CourseEnrollment.find({ studentId: userId, status: t({ $in: ['Enrolled', 'Completed'] }) }).select('offeringId').lean()).map((e) => e.offeringId);
}

async function studentExams(req, res, next) {
  try {
    const ids = await studentOfferingIds(req.user.sub);
    const items = await Exam.find({ offeringId: t({ $in: ids }) }).populate(OFFERING_POPULATE).sort({ startsAt: 1 }).lean();
    // Schedule only: marks are under /student/results.
    res.json({
      items: items.map((e) => {
        const v = examView(e);
        return { _id: v._id, type: v.type, title: v.title, course: v.course, courseCode: v.courseCode, teacher: v.teacher, sections: v.sections, startsAt: v.startsAt, endsAt: v.endsAt, durationMinutes: v.durationMinutes, room: v.room, totalMarks: v.totalMarks, weightage: v.weightage, instructions: v.instructions };
      }),
    });
  } catch (err) { next(err); }
}

async function studentResults(req, res, next) {
  try {
    const ids = await studentOfferingIds(req.user.sub);
    const [offerings, exams, marks, results, transcript] = await Promise.all([
      CourseOffering.find({ _id: t({ $in: ids }) }).populate('catalogCourseId', 'code title creditHours').populate('semesterId', 'name').populate('teacherId', 'name').lean(),
      Exam.find({ offeringId: t({ $in: ids }), marksStatus: 'Published' }).sort({ startsAt: 1 }).lean(),
      ExamMark.find({ studentId: req.user.sub }).lean(),
      CourseResult.find({ studentId: req.user.sub }).lean(),
      transcriptFor(req.user.sub),
    ]);
    const markOf = Object.fromEntries(marks.map((m) => [String(m.examId), m]));
    const resultOf = Object.fromEntries(results.map((r) => [String(r.offeringId), r]));
    res.json({
      courses: offerings.map((o) => {
        const r = resultOf[String(o._id)];
        return {
          offeringId: o._id, code: o.catalogCourseId?.code, title: o.catalogCourseId?.title, creditHours: o.catalogCourseId?.creditHours,
          semester: o.semesterId?.name, teacher: o.teacherId?.name || '',
          exams: exams.filter((e) => String(e.offeringId) === String(o._id)).map((e) => ({
            _id: e._id, title: e.title, type: e.type, totalMarks: e.totalMarks, weightage: e.weightage,
            marks: markOf[String(e._id)]?.absent ? null : (markOf[String(e._id)]?.marks ?? null), absent: !!markOf[String(e._id)]?.absent,
          })),
          result: r ? { percentage: r.percentage, grade: r.grade, gradePoints: r.gradePoints, passed: r.passed, publishedAt: r.publishedAt } : null,
        };
      }),
      semesters: transcript?.semesters.map((s) => ({ name: s.name, gpa: s.gpa, cgpaToDate: s.cgpaToDate, creditsEarned: s.creditsEarned })) || [],
      cgpa: transcript?.cgpa ?? null,
      creditsEarned: transcript?.creditsEarned || 0,
    });
  } catch (err) { next(err); }
}

async function myTranscript(req, res, next) {
  try {
    res.json({ transcript: await transcriptFor(req.user.sub) });
  } catch (err) { next(err); }
}

async function myTranscriptPdf(req, res, next) {
  try {
    sendTranscriptPdf(res, await transcriptFor(req.user.sub));
  } catch (err) { next(err); }
}

module.exports = {
  listExams, createExam, updateExam, deleteExam, examMarksForOffice, returnMarks, publishMarks,
  resultsOverview, previewResults, publishResults, getGrading, updateGrading, searchStudents, studentTranscript, studentTranscriptPdf,
  teacherExams, teacherMarks, saveTeacherMarks, studentExams, studentResults, myTranscript, myTranscriptPdf,
};
