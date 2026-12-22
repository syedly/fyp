/**
 * Roll numbers: a student's permanent, unique university ID, made when the account is created.
 *   PROGRAM-<F|S><yy>-<n>   BSCS-F27-1, BSCS-F27-2 … BSCS-S28-1 … BSCE-F27-1
 * n counts up per admission batch (degree program + admission term), starting at 1. The counter is a single atomic
 * increment on the batch, and every number is written to the RollNumberLedger whose unique index makes a repeat or a
 * reuse impossible, even for simultaneous admissions or after a student is deleted.
 * The number never changes when the student moves to another semester; only a Super Admin correction (changeRoll) can.
 */
const mongoose = require('mongoose');
const AcademicSession = require('../models/AcademicSession');
const AdmissionBatch = require('../models/AdmissionBatch');
const RollNumberLedger = require('../models/RollNumberLedger');
const ClassSection = require('../models/ClassSection');
const DegreeProgram = require('../models/DegreeProgram');
const Department = require('../models/Department');
const terms = require('./academicTerms');

const t = mongoose.trusted;
const ROLL_RE = /^[A-Z0-9]{2,12}-[FS]\d{2}-\d{1,6}$/;

/** Season and calendar year of an AcademicSession (older free-named sessions: from their start date). */
function termOf(session) {
  const start = new Date(session.startDate);
  const season = session.season || (start.getUTCMonth() >= 6 ? 'Fall' : 'Spring');
  return { season, year: session.year || start.getUTCFullYear() };
}

/** The session new students are admitted into: the one their section belongs to, else the running or next one. */
async function admissionSessionFor({ admissionSessionId, sectionId } = {}) {
  if (admissionSessionId) { const s = await AcademicSession.findById(admissionSessionId); if (s) return s; }
  if (sectionId) {
    const sec = await ClassSection.findById(sectionId).select('sessionId').lean();
    const s = sec && await AcademicSession.findById(sec.sessionId);
    if (s) return s;
  }
  const today = new Date();
  return await AcademicSession.findOne({ status: 'Active' }).sort({ startDate: -1 })
    || await AcademicSession.findOne({ startDate: t({ $lte: today }), endDate: t({ $gte: today }), status: t({ $nin: ['Archived', 'Cancelled'] }) })
    || await AcademicSession.findOne({ status: 'Upcoming' }).sort({ startDate: 1 })
    || await AcademicSession.findOne({ status: t({ $nin: ['Archived', 'Cancelled'] }) }).sort({ startDate: -1 });
}

/** Finds or creates the batch of a program and term, adding `inc` to its roll counter in one atomic step. */
async function bumpBatch(program, session, inc = 1) {
  const { season, year } = termOf(session);
  const dept = await Department.findById(program.departmentId).select('facultyId').lean();
  const batchCode = `${program.code}-${terms.LETTER[season]}${String(year % 100).padStart(2, '0')}`;
  const years = program.durationYears || Math.ceil((program.totalSemesters || 8) / 2);
  const make = () => AdmissionBatch.findOneAndUpdate(
    { programId: program._id, sessionId: session._id },
    {
      $inc: { lastSeq: inc },
      $setOnInsert: {
        batchCode, facultyId: dept?.facultyId || null, departmentId: program.departmentId, season, admissionYear: year,
        durationYears: years, totalSemesters: program.totalSemesters || 8, expectedGraduationYear: year + years, status: 'Active',
      },
    },
    { upsert: true, returnDocument: 'after' },
  );
  try { return await make(); } catch (err) {
    if (err.code === 11000) return make(); // another admission created the batch at the same moment
    throw err;
  }
}

/**
 * Issues the next roll number of the student's batch. Returns { rollNumber, batch, session }.
 * `student`: { _id, programId, sectionId?, admissionSessionId? }
 */
async function issueRoll(student, { by = null } = {}) {
  const program = student.programId ? await DegreeProgram.findById(student.programId).select('code departmentId durationYears totalSemesters').lean() : null;
  if (!program) throw Object.assign(new Error('A student needs a degree program to get a roll number'), { status: 400, code: 'VALIDATION_ERROR' });
  const session = await admissionSessionFor(student);
  if (!session) throw Object.assign(new Error('There is no academic session to admit the student into. Add one under Academics → Sessions first.'), { status: 400, code: 'VALIDATION_ERROR' });
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const batch = await bumpBatch(program, session, 1);
    const rollNumber = `${program.code}-${batch.batchCode.split('-').pop()}-${batch.lastSeq}`.toUpperCase();
    try {
      await RollNumberLedger.create({ roll: rollNumber, studentId: student._id, batchId: batch._id, issuedBy: by });
      return { rollNumber, batch, session };
    } catch (err) {
      if (err.code !== 11000) throw err; // taken (an old number written by hand): the counter moves on to the next one
    }
  }
  throw new Error('Could not issue a roll number');
}

/**
 * Super Admin correction of a roll number. The new number must be well formed and never used before (the ledger keeps
 * every number ever issued). The old number stays in the ledger as replaced. Returns { from, to }.
 */
async function changeRoll(student, newRoll, { by, reason = '' } = {}) {
  const to = String(newRoll || '').trim().toUpperCase();
  if (!ROLL_RE.test(to)) throw Object.assign(new Error('A roll number looks like BSCS-F27-12 (program, F or S and the year, then the number)'), { status: 400, code: 'VALIDATION_ERROR' });
  const from = student.rollNumber;
  if (to === from) throw Object.assign(new Error('That is already the roll number'), { status: 400, code: 'VALIDATION_ERROR' });
  try {
    await RollNumberLedger.create({ roll: to, studentId: student._id, batchId: student.batchId || null, reason, issuedBy: by });
  } catch (err) {
    if (err.code === 11000) throw Object.assign(new Error(`${to} is already in use or was used before; roll numbers are never reused`), { status: 409, code: 'ROLL_TAKEN' });
    throw err;
  }
  if (from) await RollNumberLedger.updateOne({ roll: from }, { $set: { replacedBy: to } });
  return { from, to };
}

/** Roll-number range and head count of a batch: { first, last, students }. */
async function batchRange(batch, studentCount) {
  const code = batch.batchCode;
  return { first: batch.lastSeq ? `${code}-1` : null, last: batch.lastSeq ? `${code}-${batch.lastSeq}` : null, issued: batch.lastSeq, students: studentCount };
}

module.exports = { issueRoll, changeRoll, bumpBatch, admissionSessionFor, termOf, batchRange, ROLL_RE };
