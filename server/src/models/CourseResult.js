const { Schema, model } = require('mongoose');

/**
 * A student's final result in an offering, computed from the published exams' weighted marks and the grading
 * scale when the Examination office publishes the offering's result. Used for GPA, CGPA and transcripts.
 * Republishing recomputes it.
 */
const courseResultSchema = new Schema(
  {
    offeringId: { type: Schema.Types.ObjectId, ref: 'CourseOffering', required: true, index: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', required: true, index: true },
    catalogCourseId: { type: Schema.Types.ObjectId, ref: 'CatalogCourse', required: true },
    courseCode: String,
    courseTitle: String,
    creditHours: { type: Number, required: true, min: 0 },
    percentage: { type: Number, required: true },
    grade: { type: String, required: true },
    gradePoints: { type: Number, required: true },
    passed: { type: Boolean, required: true },
    // Per-exam breakdown at publication time.
    breakdown: [{
      examId: { type: Schema.Types.ObjectId, ref: 'Exam' },
      title: String,
      type: { type: String },
      marks: Number,
      totalMarks: Number,
      weightage: Number,
      absent: Boolean,
    }],
    publishedAt: { type: Date, default: Date.now },
    publishedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

courseResultSchema.index({ offeringId: 1, studentId: 1 }, { unique: true });

module.exports = model('CourseResult', courseResultSchema);
