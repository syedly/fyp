const mongoose = require('mongoose');

const leaveRequestSchema = new mongoose.Schema(
  {
    teacherId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    studentName: { type: String, required: true, trim: true, maxlength: 120 },
    courseTitle: { type: String, trim: true, maxlength: 200, default: 'General' },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    from: { type: String, required: true },
    to: { type: String, required: true },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },
  },
  { timestamps: true },
);

module.exports = mongoose.model('LeaveRequest', leaveRequestSchema);
