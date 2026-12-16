const { Schema, model } = require('mongoose');

const STAFF_ATTENDANCE_STATUSES = ['Present', 'Absent', 'Late', 'Half Day', 'On Leave'];

/**
 * Daily attendance of an employee (teaching and non-teaching staff), kept by the HR office.
 * "On Leave" rows come from an approved staff leave (source 'leave') and only a Super Admin can change them.
 */
const staffAttendanceSchema = new Schema(
  {
    staffId: { type: Schema.Types.ObjectId, ref: 'StaffMember', required: true },
    date: { type: Date, required: true, index: true },
    status: { type: String, enum: STAFF_ATTENDANCE_STATUSES, required: true },
    checkIn: { type: String, default: '' },
    checkOut: { type: String, default: '' },
    remarks: { type: String, maxlength: 300, default: '' },
    source: { type: String, enum: ['hr', 'leave', 'override'], default: 'hr' },
    leaveId: { type: Schema.Types.ObjectId, ref: 'StaffLeave', default: null },
    markedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

staffAttendanceSchema.index({ staffId: 1, date: 1 }, { unique: true });

module.exports = model('StaffAttendance', staffAttendanceSchema);
module.exports.STAFF_ATTENDANCE_STATUSES = STAFF_ATTENDANCE_STATUSES;
