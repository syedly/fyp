const { Schema, model } = require('mongoose');

const attendanceSchema = new Schema({
  courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
  date: { type: Date, required: true },
  sessionCode: { type: String, required: true },
  sessionOpenedAt: { type: Date, required: true },
  sessionExpiresAt: { type: Date, required: true },
  geoFence: {
    enabled: { type: Boolean, default: false },
    centerLat: Number,
    centerLng: Number,
    radiusMeters: Number,
  },
  presentStudents: [{
    studentId: { type: Schema.Types.ObjectId, ref: 'User' },
    checkedInAt: Date,
  }],
});

attendanceSchema.index({ courseId: 1, date: 1 });

module.exports = model('Attendance', attendanceSchema);
