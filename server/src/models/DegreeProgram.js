const { Schema, model } = require('mongoose');

const degreeProgramSchema = new Schema(
  {
    programId: { type: String, required: true, unique: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', required: true, index: true },
    degreeLevel: {
      type: String,
      enum: ['BS', 'MS', 'PhD', 'Associate', 'Diploma', 'Other'],
      default: 'BS',
    },
    durationYears: { type: Number, default: 4, min: 1, max: 10 },
    totalSemesters: { type: Number, default: 8, min: 1, max: 20 },
    description: { type: String, trim: true, default: '' },
    status: { type: String, enum: ['Active', 'Inactive', 'Archived'], default: 'Active', index: true },
  },
  { timestamps: true },
);

degreeProgramSchema.index({ departmentId: 1, code: 1 }, { unique: true });

module.exports = model('DegreeProgram', degreeProgramSchema);
