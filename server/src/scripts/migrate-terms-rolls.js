/**
 * One-time, repeatable migration (npm run migrate:terms): moves older data to the new term naming and roll numbers.
 *  - Fall/Spring sessions get `year` and the new ID/name (FALL27-28 → F27 "Fall 2027", SPR27-28 → S28 "Spring 2028");
 *    a Spring session whose dates fall in the wrong year is moved to the standard dates of its term.
 *  - Every student without a roll number gets one from their batch (program + admission term), in order of creation;
 *    the registration number mirrors it. Existing roll numbers are never changed.
 * Safe to run again: nothing that is already migrated is touched.
 */
const { runSeed } = require('./seedUtils');
const mongoose = require('mongoose');
const AcademicSession = require('../models/AcademicSession');
const Semester = require('../models/Semester');
const User = require('../models/User');
const RollNumberLedger = require('../models/RollNumberLedger');
const terms = require('../services/academicTerms');
const { issueRoll } = require('../services/rollNumbers');

const t = mongoose.trusted;

async function migrate() {
  const sessions = await AcademicSession.find({ season: t({ $in: terms.SEASONS }) });
  for (const s of sessions) {
    const year = s.year || terms.yearFromAcademic(s.season, s.startYear);
    const id = terms.identity(s.season, year);
    const clash = id.sessionId !== s.sessionId && await AcademicSession.exists({ sessionId: id.sessionId, _id: t({ $ne: s._id }) });
    if (clash) { console.log(`  ${s.sessionId}: ${id.sessionId} already exists, skipped`); continue; }
    const std = await terms.datesFor(s.season, year);
    const wrongYear = s.startDate.getUTCFullYear() !== std.startDate.getUTCFullYear();
    const dates = wrongYear ? std : { startDate: s.startDate, endDate: s.endDate };
    await AcademicSession.updateOne({ _id: s._id }, { $set: { sessionId: id.sessionId, name: id.name, year, startYear: id.startYear, ...dates } });
    await Semester.updateMany({ sessionId: s._id }, { $set: { semesterId: id.sessionId, name: id.name, ...dates } });
    console.log(`  ${s.sessionId} → ${id.sessionId} (${id.name})${wrongYear ? ', dates moved to the standard term dates' : ''}`);
  }

  const students = await User.find({ role: 'Student', rollNumber: t({ $in: [null, ''] }) }).sort({ createdAt: 1 });
  for (const u of students) {
    const issued = await issueRoll({ _id: u._id, programId: u.programId, sectionId: u.sectionId, admissionSessionId: u.admissionSessionId });
    await User.updateOne({ _id: u._id }, { $set: { rollNumber: issued.rollNumber, registrationNo: issued.rollNumber, batchId: issued.batch._id, admissionSessionId: issued.session._id } });
    console.log(`  ${u.name}: ${u.registrationNo || '—'} → ${issued.rollNumber}`);
  }
  console.log(`Roll numbers issued: ${students.length}. Ledger rows: ${await RollNumberLedger.countDocuments()}.`);
}

runSeed('migrate terms and roll numbers', migrate);
