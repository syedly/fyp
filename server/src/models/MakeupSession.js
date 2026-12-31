const { Schema, model } = require('mongoose');
const { ownTimeProblem } = require('../constants/timetable');

const ATTENDANCE_STATUSES = ['Present', 'Absent', 'Late', 'Approved Leave'];

/** One scheduled makeup class (a dated session) with its own attendance and the syllabus topics it covered. */
const makeupSessionSchema = new Schema(
  {
    // Booked for a teacher's application, or by the office for a class lost to a holiday or a cancellation (or both).
    requestId: { type: Schema.Types.ObjectId, ref: 'MakeupRequest', default: null, index: true },
    missedClassId: { type: Schema.Types.ObjectId, ref: 'MissedClass', default: null, index: true },
    offeringId: { type: Schema.Types.ObjectId, ref: 'CourseOffering', required: true, index: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', required: true },
    title: { type: String, trim: true, maxlength: 200, default: '' },
    date: { type: Date, required: true, index: true }, // UTC midnight of the class day
    startMin: { type: Number, required: true, min: 0, max: 1440 },
    endMin: { type: Number, required: true, min: 0, max: 1440 },
    roomId: { type: Schema.Types.ObjectId, ref: 'Classroom', required: true, index: true },
    status: { type: String, enum: ['Scheduled', 'Completed', 'Cancelled'], default: 'Scheduled', index: true },
    attendance: [{
      _id: false,
      studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
      status: { type: String, enum: ATTENDANCE_STATUSES, required: true },
      // 'leave' rows come from an approved leave application; 'override' rows were changed by a Super Admin.
      source: { type: String, enum: ['teacher', 'leave', 'override'], default: 'teacher' },
      leaveId: { type: Schema.Types.ObjectId, ref: 'Application', default: null },
      overriddenBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
      overrideReason: { type: String, default: '' },
    }],
    attendanceTakenAt: { type: Date, default: null },
    topicsCovered: [{ type: Schema.Types.ObjectId }],
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
    completedAt: { type: Date, default: null },
    cancelReason: { type: String, trim: true, maxlength: 500, default: '' },
  },
  { timestamps: true },
);

/** A slot or an own time within the day. Only a new or moved session is checked, so old records stay usable. */
makeupSessionSchema.pre('validate', function validTime() {
  if (!['startMin', 'endMin'].some((k) => this.isModified(k))) return;
  const bad = ownTimeProblem(this.startMin, this.endMin);
  if (bad) this.invalidate('startMin', bad);
});

module.exports = model('MakeupSession', makeupSessionSchema);
module.exports.ATTENDANCE_STATUSES = ATTENDANCE_STATUSES;
