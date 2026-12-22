const { Schema, model } = require('mongoose');

/**
 * A student's request to improve a subject they already passed: request → exam office approval → improvement exam →
 * new result. The original CourseResult is never changed; the new result lives here, and the transcript shows every
 * attempt and counts one by the university policy (SystemSetting.improvementPolicy: best of all attempts, or the latest).
 */
const STATUSES = ['Pending', 'Approved', 'Rejected', 'Completed', 'Cancelled'];
const attemptSchema = { percentage: Number, grade: String, gradePoints: Number, passed: Boolean };

const improvementSchema = new Schema(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    rollNumber: { type: String, default: '', index: true },
    programId: { type: Schema.Types.ObjectId, ref: 'DegreeProgram', default: null },
    resultId: { type: Schema.Types.ObjectId, ref: 'CourseResult', required: true, index: true }, // the original attempt
    offeringId: { type: Schema.Types.ObjectId, ref: 'CourseOffering', required: true },
    catalogCourseId: { type: Schema.Types.ObjectId, ref: 'CatalogCourse', required: true, index: true },
    courseCode: String,
    courseTitle: String,
    creditHours: Number,
    original: { ...attemptSchema, semesterName: String },
    originalSessionId: { type: Schema.Types.ObjectId, ref: 'AcademicSession', default: null },
    improvementSessionId: { type: Schema.Types.ObjectId, ref: 'AcademicSession', required: true, index: true }, // term of the improvement exam
    scheduleId: { type: Schema.Types.ObjectId, ref: 'ExamSchedule', required: true },
    attemptNo: { type: Number, required: true, min: 1 }, // 1 = first improvement attempt
    status: { type: String, enum: STATUSES, default: 'Pending', index: true },
    requestedAt: { type: Date, default: Date.now },
    decidedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    decidedAt: Date,
    decisionReason: { type: String, default: '' },
    result: { ...attemptSchema, marks: Number, totalMarks: Number, recordedBy: { type: Schema.Types.ObjectId, ref: 'User' }, recordedAt: Date },
    finalStatus: { type: String, enum: ['', 'Improved', 'NotImproved'], default: '' },
  },
  { timestamps: true },
);

// One open request per student and subject at a time.
improvementSchema.index({ studentId: 1, resultId: 1 }, { unique: true, partialFilterExpression: { status: { $in: ['Pending', 'Approved'] } } });
improvementSchema.index({ studentId: 1, resultId: 1, attemptNo: 1 }, { unique: true, partialFilterExpression: { status: { $in: ['Pending', 'Approved', 'Completed'] } } });

module.exports = model('ImprovementRequest', improvementSchema);
module.exports.STATUSES = STATUSES;
