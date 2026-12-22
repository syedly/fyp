const { Schema, model } = require('mongoose');

/**
 * One teacher's attendance for one day, marked by staff with admin.teacher_attendance.manage (Admin → Attendance →
 * Teachers). Keyed to the teacher's own account. It replaces the HR staff register, which needed a separate staff record
 * per teacher; old staffattendances rows stay in the database untouched.
 */
const TEACHER_ATTENDANCE_STATUSES = ['Present', 'Late', 'Half Day', 'Absent', 'On Leave'];

const teacherAttendanceSchema = new Schema(
  {
    teacherId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    date: { type: Date, required: true, index: true }, // UTC midnight
    status: { type: String, enum: TEACHER_ATTENDANCE_STATUSES, required: true },
    checkIn: { type: String, default: '' }, // HH:MM
    checkOut: { type: String, default: '' },
    remarks: { type: String, maxlength: 300, default: '' },
    markedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

teacherAttendanceSchema.index({ teacherId: 1, date: 1 }, { unique: true });

module.exports = model('TeacherAttendance', teacherAttendanceSchema);
module.exports.TEACHER_ATTENDANCE_STATUSES = TEACHER_ATTENDANCE_STATUSES;
