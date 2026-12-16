const { Schema, model } = require('mongoose');

/** HR record for any employee (teaching and non-teaching). Optionally linked to a login account. */
const staffMemberSchema = new Schema(
  {
    staffId: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, trim: true, lowercase: true, maxlength: 200, default: '' },
    phone: { type: String, trim: true, maxlength: 30, default: '' },
    cnic: { type: String, trim: true, maxlength: 20, default: '' },
    designation: { type: String, required: true, trim: true, maxlength: 120 },
    category: { type: String, enum: ['Teaching', 'Non-teaching', 'Administrative'], default: 'Non-teaching', index: true },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', default: null },
    office: { type: String, trim: true, maxlength: 60, default: '' },
    employmentType: { type: String, enum: ['Permanent', 'Contract', 'Visiting'], default: 'Permanent' },
    joiningDate: Date,
    basicPay: { type: Number, min: 0 },
    annualLeaveDays: { type: Number, min: 0, max: 365, default: 20 },
    status: { type: String, enum: ['Active', 'On Leave', 'Resigned', 'Retired'], default: 'Active', index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    notes: { type: String, maxlength: 2000, default: '' },
  },
  { timestamps: true },
);

module.exports = model('StaffMember', staffMemberSchema);
