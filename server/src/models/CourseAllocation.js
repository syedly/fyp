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
    // Primary teacher owns the offering (offering.teacherId); assistants are recorded and count towards their workload.
    instructorRole: { type: String, enum: ['Primary', 'Assistant'], default: 'Primary', index: true },
    creditHours: { type: Number, min: 0, default: 0 },
    // Set when an authorised admin assigned past the teacher's workload limit.
    workloadOverride: {
      type: {
        _id: false,
        loadBefore: Number, limit: Number, newLoad: Number,
        reason: { type: String, trim: true, maxlength: 300, default: '' },
        by: { type: Schema.Types.ObjectId, ref: 'User' },
        at: Date,
      },
      default: undefined,
    },
    scheduleNote: { type: String, trim: true, default: '' },
    status: { type: String, enum: ['Active', 'Replaced', 'Cancelled'], default: 'Active', index: true },
    assignedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

courseAllocationSchema.index({ teacherId: 1, status: 1 });
courseAllocationSchema.index({ offeringId: 1, teacherId: 1, status: 1 });

module.exports = model('CourseAllocation', courseAllocationSchema);
