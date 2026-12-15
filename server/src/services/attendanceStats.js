/**
 * Attendance percentages and shortage flags.
 * percent = sessions the student checked in to / sessions held in the course (rounded); null when none were held.
 * A student is "short" when percent < the attendance threshold in System Settings (default 75).
 */
const mongoose = require('mongoose');
const Attendance = require('../models/Attendance');
const { getSettings } = require('./settings');

async function threshold() {
  return (await getSettings()).attendanceThreshold;
}

/** { [courseId]: { held, attended: { [studentId]: n } } } for the given courses. */
async function attendanceCounts(courseIds) {
  const ids = courseIds.map((c) => new mongoose.Types.ObjectId(String(c)));
  const [held, attended] = await Promise.all([
    Attendance.aggregate([{ $match: { courseId: { $in: ids } } }, { $group: { _id: '$courseId', n: { $sum: 1 } } }]),
    Attendance.aggregate([
      { $match: { courseId: { $in: ids } } },
      { $unwind: '$presentStudents' },
      { $group: { _id: { c: '$courseId', s: '$presentStudents.studentId' }, n: { $sum: 1 } } },
    ]),
  ]);
  const out = Object.fromEntries(ids.map((id) => [String(id), { held: 0, attended: {} }]));
  for (const h of held) out[String(h._id)].held = h.n;
  for (const a of attended) out[String(a._id.c)].attended[String(a._id.s)] = a.n;
  return out;
}

function row(counts, studentId, limit) {
  const attended = counts.attended[String(studentId)] || 0;
  const percent = counts.held ? Math.round((attended / counts.held) * 100) : null;
  return { attended, held: counts.held, percent, short: percent !== null && percent < limit };
}

module.exports = { threshold, attendanceCounts, row };
