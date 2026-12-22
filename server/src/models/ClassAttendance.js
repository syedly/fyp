const { Schema, model } = require('mongoose');

const ATTENDANCE_STATUSES = ['Present', 'Absent', 'Late', 'Approved Leave'];

/**
 * The official attendance register of one regular class meeting (an offering on one date of its weekly slot).
 * - Teachers mark Present / Absent / Late for their own offering; "Approved Leave" rows come only from an approved
 *   leave application (source 'leave') and are locked for the teacher.
 * - A Super Admin may override any row (source 'override', with a reason); overrides are kept in `overrides`.
 * - Only Submitted registers count towards attendance percentages. Draft registers can exist before the class
 *   (created when a leave is approved) or while the teacher is still marking.
 */
const recordSchema = new Schema({
  _id: false,
  studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ATTENDANCE_STATUSES, required: true },
  source: { type: String, enum: ['teacher', 'leave', 'override'], default: 'teacher' },
  leaveId: { type: Schema.Types.ObjectId, ref: 'Application', default: null },
  overriddenBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  overrideReason: { type: String, default: '' },
  markedAt: { type: Date, default: Date.now },
});

const classAttendanceSchema = new Schema(
  {
    offeringId: { type: Schema.Types.ObjectId, ref: 'CourseOffering', required: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', required: true, index: true },
    scheduleId: { type: Schema.Types.ObjectId, ref: 'ClassSchedule', default: null },
    date: { type: Date, required: true, index: true },
    startMin: Number,
    endMin: Number,
    roomId: { type: Schema.Types.ObjectId, ref: 'Classroom', default: null },
    status: { type: String, enum: ['Draft', 'Submitted'], default: 'Draft', index: true },
    records: [recordSchema],
    takenBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    submittedAt: Date,
    overrides: [{
      _id: false, studentId: { type: Schema.Types.ObjectId, ref: 'User' }, from: String, to: String, reason: String,
      by: { type: Schema.Types.ObjectId, ref: 'User' }, at: { type: Date, default: Date.now },
    }],
  },
  { timestamps: true },
);

classAttendanceSchema.index({ offeringId: 1, date: 1 }, { unique: true });
classAttendanceSchema.index({ 'records.studentId': 1, date: 1 });

module.exports = model('ClassAttendance', classAttendanceSchema);
module.exports.ATTENDANCE_STATUSES = ATTENDANCE_STATUSES;
