const { Schema, model } = require('mongoose');

const courseEnrollmentSchema = new Schema(
  {
    enrollmentId: { type: String, required: true, unique: true, trim: true, index: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    offeringId: { type: Schema.Types.ObjectId, ref: 'CourseOffering', required: true, index: true },
    sessionId: { type: Schema.Types.ObjectId, ref: 'AcademicSession', required: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', required: true },
    programId: { type: Schema.Types.ObjectId, ref: 'DegreeProgram', default: null },
    sectionId: { type: Schema.Types.ObjectId, ref: 'ClassSection', default: null },
    status: { type: String, enum: ['Enrolled', 'Dropped', 'Completed', 'Withdrawn'], default: 'Enrolled', index: true },
    enrolledBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    // Auto = from the student's section (services/autoEnroll keeps these in step); Manual = added by the office.
    source: { type: String, enum: ['Auto', 'Manual'], default: 'Manual', index: true },
  },
  { timestamps: true },
);

courseEnrollmentSchema.index(
  { studentId: 1, offeringId: 1 },
  { unique: true, partialFilterExpression: { status: 'Enrolled' } },
);

module.exports = model('CourseEnrollment', courseEnrollmentSchema);
