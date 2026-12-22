const { Schema, model } = require('mongoose');

const departmentSchema = new Schema(
  {
    departmentId: { type: String, required: true, unique: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    facultyId: { type: Schema.Types.ObjectId, ref: 'AcademicFaculty', required: true, index: true },
    description: { type: String, trim: true, default: '' },
    coordinatorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    status: { type: String, enum: ['Active', 'Inactive', 'Archived'], default: 'Active', index: true },
  },
  { timestamps: true },
);

departmentSchema.index({ facultyId: 1, code: 1 }, { unique: true });

module.exports = model('Department', departmentSchema);
