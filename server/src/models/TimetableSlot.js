const mongoose = require('mongoose');

const timetableSlotSchema = new mongoose.Schema(
  {
    teacherId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', default: null },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    time: { type: String, required: true, trim: true, maxlength: 32 },
    room: { type: String, trim: true, maxlength: 80, default: 'Classroom' },
    day: { type: Number, required: true, min: 0, max: 6 }, // 0=Sun … 6=Sat
  },
  { timestamps: true },
);

module.exports = mongoose.model('TimetableSlot', timetableSlotSchema);
