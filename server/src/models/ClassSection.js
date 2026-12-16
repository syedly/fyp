const { Schema, model } = require('mongoose');

const classSectionSchema = new Schema(
  {
    sectionId: { type: String, required: true, unique: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    programId: { type: Schema.Types.ObjectId, ref: 'DegreeProgram', required: true, index: true },
    sessionId: { type: Schema.Types.ObjectId, ref: 'AcademicSession', required: true, index: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', required: true, index: true },
    maxCapacity: { type: Number, default: 25, min: 1 },
    // Regular (Mon–Sat) or Weekend (Sat–Sun) classes: decides the timetable days and slots.
    shift: { type: String, enum: ['Regular', 'Weekend'], default: 'Regular' },
    // Which semester of the degree program this cohort is in (1–8 for a 4-year BS); drives the curriculum.
    semesterNumber: { type: Number, default: 1, min: 1, max: 20 },
    status: { type: String, enum: ['Active', 'Inactive', 'Archived'], default: 'Active', index: true },
  },
  { timestamps: true },
);

classSectionSchema.index({ programId: 1, semesterId: 1, name: 1 }, { unique: true });

module.exports = model('ClassSection', classSectionSchema);
