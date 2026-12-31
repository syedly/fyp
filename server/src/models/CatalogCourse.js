const { Schema, model } = require('mongoose');

/** Permanent university course catalog entry (not a teaching delivery). */
const catalogCourseSchema = new Schema(
  {
    courseId: { type: String, required: true, unique: true, trim: true, index: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    title: { type: String, required: true, trim: true },
    shortName: { type: String, trim: true, default: '' },
    description: { type: String, trim: true, default: '' },
    category: { type: String, trim: true, default: 'General' },
    level: { type: String, enum: ['Undergraduate', 'Graduate', 'Doctoral', 'Other'], default: 'Undergraduate' },
    courseType: {
      type: String,
      enum: ['Core', 'Elective', 'General Education', 'University Required'],
      default: 'Core',
    },
    facultyId: { type: Schema.Types.ObjectId, ref: 'AcademicFaculty', required: true, index: true },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', required: true, index: true },
    programIds: [{ type: Schema.Types.ObjectId, ref: 'DegreeProgram' }],
    recommendedSemester: { type: Number, default: 1, min: 1, max: 20 },
    creditHours: { type: Number, default: 3, min: 0 },
    theoryCreditHours: { type: Number, default: 3, min: 0 },
    labCreditHours: { type: Number, default: 0, min: 0 },
    durationWeeks: { type: Number, default: 14, min: 1 },
    prerequisites: [{ type: Schema.Types.ObjectId, ref: 'CatalogCourse' }],
    learningOutcomes: [{ type: String, trim: true }],
    objectives: { type: String, trim: true, default: '' },
    recommendedBooks: { type: String, trim: true, default: '' },
    referenceMaterials: { type: String, trim: true, default: '' },
    // How the course is marked, e.g. "Midterm 30%, assignments 20%, final 50%" (part of the outline).
    assessmentCriteria: { type: String, trim: true, maxlength: 4000, default: '' },
    // Course syllabus: chapters -> topics (each topic has a stable _id that SyllabusProgress points to).
    syllabus: {
      chapters: [{
        title: { type: String, trim: true, maxlength: 200, required: true },
        topics: [{
          title: { type: String, trim: true, maxlength: 300, required: true },
          week: { type: Number, min: 1, max: 30, default: null },
        }],
      }],
      weeklyPlan: { type: String, trim: true, maxlength: 5000, default: '' },
      practicalWork: { type: String, trim: true, maxlength: 3000, default: '' },
    },
    status: { type: String, enum: ['Active', 'Inactive', 'Archived'], default: 'Active', index: true },
  },
  { timestamps: true },
);

catalogCourseSchema.index({ code: 1 }, { unique: true });

// Total credit hours = theory + practical (lab). A course saved with only a total (older forms, imports) is treated as all theory.
catalogCourseSchema.pre('validate', function totalCredits() {
  const theory = Number(this.theoryCreditHours) || 0;
  const lab = Number(this.labCreditHours) || 0;
  if (theory + lab > 0) this.creditHours = theory + lab;
  else if (Number(this.creditHours) > 0) { this.theoryCreditHours = Number(this.creditHours); this.labCreditHours = 0; }
  else this.creditHours = 0;
});

module.exports = model('CatalogCourse', catalogCourseSchema);
