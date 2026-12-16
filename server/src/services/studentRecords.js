/**
 * Student record history (spec v2 Phase 14). logRecord() stores one event; recordChanges() compares a student's
 * semester, section, program and standing before and after an edit and stores what changed. Logging never makes
 * the change itself fail.
 */
const StudentRecordEvent = require('../models/StudentRecordEvent');

const pick = (u) => ({
  semester: u?.currentSemester ?? null,
  sectionId: u?.sectionId || null,
  programId: u?.programId || null,
  status: u?.academicStatus || 'Active',
});

async function logRecord(studentId, type, { from = null, to = null, remarks = '', source = '', refId = null, by = null } = {}) {
  try {
    return await StudentRecordEvent.create({ studentId, type, from, to, remarks: String(remarks || '').slice(0, 500), source, refId, by });
  } catch (err) {
    console.error('Student record log failed:', err.message);
    return null;
  }
}

/** before/after: student documents (or plain objects) with currentSemester, sectionId, programId, academicStatus. */
async function recordChanges(studentId, before, after, { remarks = '', source = 'User edit', by = null } = {}) {
  const a = pick(before);
  const b = pick(after);
  const same = (x, y) => String(x ?? '') === String(y ?? '');
  const events = [];
  if (!same(a.programId, b.programId)) events.push('ProgramChanged');
  if (!same(a.semester, b.semester)) events.push(b.semester === (a.semester || 0) + 1 ? 'Promoted' : 'SemesterChanged');
  else if (!same(a.sectionId, b.sectionId)) events.push('SectionChanged');
  if (!same(a.status, b.status)) events.push(b.status === 'Graduated' ? 'Graduated' : 'StatusChanged');
  for (const type of events) await logRecord(studentId, type, { from: a, to: b, remarks, source, by });
  return events;
}

module.exports = { logRecord, recordChanges, snapshotOf: pick };
