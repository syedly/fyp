const mongoose = require('mongoose');
const AdmissionBatch = require('../models/AdmissionBatch');
const User = require('../models/User');
require('../models/AcademicFaculty'); require('../models/Department'); require('../models/DegreeProgram'); require('../models/AcademicSession'); require('../models/ClassSection');
const { isSuperAdmin } = require('../constants/permissions');
const { changeRoll, batchRange } = require('../services/rollNumbers');
const { logRecord } = require('../services/studentRecords');
const escapeRegex = (x = '') => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const t = mongoose.trusted;

/** Admission batches (program + admission term) with head count and roll range. */
async function listBatches(req, res, next) {
  try {
    const q = {};
    if (req.query.programId) q.programId = req.query.programId;
    if (req.query.sessionId) q.sessionId = req.query.sessionId;
    if (req.query.facultyId) q.facultyId = req.query.facultyId;
    if (req.query.search) q.batchCode = t(new RegExp(escapeRegex(req.query.search), 'i'));
    const batches = await AdmissionBatch.find(q).sort({ admissionYear: -1, batchCode: 1 })
      .populate('programId', 'name code').populate('sessionId', 'name sessionId status').populate('facultyId', 'name').populate('departmentId', 'name').lean();
    const counts = await User.aggregate([{ $match: { role: 'Student', batchId: { $in: batches.map((b) => b._id) } } }, { $group: { _id: '$batchId', n: { $sum: 1 } } }]);
    const items = [];
    for (const b of batches) {
      const n = counts.find((c) => String(c._id) === String(b._id))?.n || 0;
      items.push({ ...b, studentCount: n, rolls: await batchRange(b, n) });
    }
    res.json({ items });
  } catch (err) { next(err); }
}

async function batchStudents(req, res, next) {
  try {
    const batch = await AdmissionBatch.findById(req.params.id).lean();
    if (!batch) return res.status(404).json({ error: 'Batch not found' });
    const students = await User.find({ role: 'Student', batchId: batch._id }).select('name email rollNumber currentSemester academicStatus sectionId').populate('sectionId', 'name').lean();
    students.sort((a, b) => Number(String(a.rollNumber).split('-').pop()) - Number(String(b.rollNumber).split('-').pop()));
    res.json({ batch, items: students });
  } catch (err) { next(err); }
}

/** Student lookup by roll number (exact). */
async function findByRoll(req, res, next) {
  try {
    const roll = String(req.query.roll || '').trim().toUpperCase();
    const user = roll && await User.findOne({ role: 'Student', rollNumber: roll }).select('name email rollNumber currentSemester programId batchId').populate('programId', 'name code').lean();
    if (!user) return res.status(404).json({ error: 'No student has that roll number' });
    res.json({ student: user });
  } catch (err) { next(err); }
}

/** Super Admin only: correct a student's roll number. The ledger keeps every number ever used; the change is audited. */
async function correctRoll(req, res, next) {
  try {
    if (!isSuperAdmin(req.adminUser)) return res.status(403).json({ error: 'Only the Super Admin can correct a roll number', code: 'SUPER_ADMIN_ONLY' });
    const student = await User.findOne({ _id: req.params.id, role: 'Student' });
    if (!student) return res.status(404).json({ error: 'Student not found' });
    const reason = String(req.body.reason || '').trim();
    if (reason.length < 5) return res.status(400).json({ error: 'Give the reason for the correction (at least 5 characters)', code: 'VALIDATION_ERROR' });
    const { from, to } = await changeRoll(student, req.body.rollNumber, { by: req.user.sub, reason });
    student.rollNumber = to;
    student.registrationNo = to;
    await student.save();
    await logRecord(student._id, 'RollNumberChanged', { from: { rollNumber: from }, to: { rollNumber: to }, remarks: reason, source: 'Super Admin correction', by: req.user.sub });
    // The audit log middleware records this request (who, when, the new number and the reason).
    res.json({ student: { _id: student._id, name: student.name, rollNumber: to }, from, to });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message, code: err.code });
    next(err);
  }
}

module.exports = { listBatches, batchStudents, findByRoll, correctRoll };
