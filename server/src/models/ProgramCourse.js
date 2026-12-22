const { Schema, model } = require('mongoose');

/**
 * Curriculum (scheme of studies): which catalog course a degree program teaches in which of its semesters.
 * One catalog course can sit in many programs, at different semesters (e.g. Database Systems: BSCS 4, BSIT 3).
 */
const programCourseSchema = new Schema(
  {
    programId: { type: Schema.Types.ObjectId, ref: 'DegreeProgram', required: true, index: true },
    semesterNumber: { type: Number, required: true, min: 1, max: 20 },
    catalogCourseId: { type: Schema.Types.ObjectId, ref: 'CatalogCourse', required: true, index: true },
    courseType: { type: String, enum: ['Core', 'Elective', 'General Education', 'University Required'], default: 'Core' },
    sortOrder: { type: Number, default: 0 },
    status: { type: String, enum: ['Active', 'Inactive'], default: 'Active', index: true },
  },
  { timestamps: true },
);

programCourseSchema.index({ programId: 1, catalogCourseId: 1 }, { unique: true });
programCourseSchema.index({ programId: 1, semesterNumber: 1, sortOrder: 1 });

module.exports = model('ProgramCourse', programCourseSchema);
