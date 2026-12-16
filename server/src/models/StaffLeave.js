const { Schema, model } = require('mongoose');

/** A staff leave request (filed by the employee if they have an account, or by HR), decided by HR. */
const staffLeaveSchema = new Schema(
  {
    staffId: { type: Schema.Types.ObjectId, ref: 'StaffMember', required: true, index: true },
    type: { type: String, enum: ['Casual', 'Sick', 'Annual', 'Other'], required: true },
    from: { type: Date, required: true },
    to: { type: Date, required: true },
    days: { type: Number, required: true, min: 1 },
    reason: { type: String, required: true, maxlength: 1000 },
    status: { type: String, enum: ['Pending', 'Approved', 'Rejected'], default: 'Pending', index: true },
    remarks: { type: String, default: '' },
    filedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    decidedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    decidedAt: Date,
  },
  { timestamps: true },
);

module.exports = model('StaffLeave', staffLeaveSchema);
