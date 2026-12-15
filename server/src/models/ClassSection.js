const { Schema, model } = require('mongoose');

const classSectionSchema = new Schema(
  {
    sectionId: { type: String, required: true, unique: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    programId: { type: Schema.Types.ObjectId, ref: 'DegreeProgram', required: true, index: true },
    sessionId: { type: Schema.Types.ObjectId, ref: 'AcademicSession', required: true, index: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', required: true, index: true },
    maxCapacity: { type: Number, default: 50, min: 1 },
    status: { type: String, enum: ['Active', 'Inactive', 'Archived'], default: 'Active', index: true },
  },
  { timestamps: true },
);

classSectionSchema.index({ programId: 1, semesterId: 1, name: 1 }, { unique: true });

module.exports = model('ClassSection', classSectionSchema);
