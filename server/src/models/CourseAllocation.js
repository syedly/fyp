const { Schema, model } = require('mongoose');

/** Historical / current teacher allocation to a course offering. */
const courseAllocationSchema = new Schema(
  {
    allocationId: { type: String, required: true, unique: true, trim: true, index: true },
    offeringId: { type: Schema.Types.ObjectId, ref: 'CourseOffering', required: true, index: true },
    teacherId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    sessionId: { type: Schema.Types.ObjectId, ref: 'AcademicSession', required: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', required: true },
    programId: { type: Schema.Types.ObjectId, ref: 'DegreeProgram', default: null },
    sectionId: { type: Schema.Types.ObjectId, ref: 'ClassSection', default: null },
    teachingType: { type: String, enum: ['Theory', 'Lab', 'Both'], default: 'Theory' },
    scheduleNote: { type: String, trim: true, default: '' },
    status: { type: String, enum: ['Active', 'Replaced', 'Cancelled'], default: 'Active', index: true },
    assignedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

module.exports = model('CourseAllocation', courseAllocationSchema);
