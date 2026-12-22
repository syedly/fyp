/**
 * One change in a student's academic record (spec v2 Phase 14): admission, promotion to the next semester, a
 * semester / section / program change, a change of standing (withdrawn, suspended, reinstated) or graduation.
 * Written by the server whenever such a change is made, never edited afterwards. Course enrollments are read from
 * CourseEnrollment itself.
 */
const { Schema, model } = require('mongoose');

const TYPES = ['Admitted', 'Promoted', 'SemesterChanged', 'SectionChanged', 'ProgramChanged', 'StatusChanged', 'Graduated', 'RollNumberChanged'];

const snapshot = new Schema({
  semester: { type: Number, default: null },
  sectionId: { type: Schema.Types.ObjectId, ref: 'ClassSection', default: null },
  programId: { type: Schema.Types.ObjectId, ref: 'DegreeProgram', default: null },
  status: { type: String, default: null },
}, { _id: false });

const studentRecordEventSchema = new Schema(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, enum: TYPES, required: true, index: true },
    from: { type: snapshot, default: null },
    to: { type: snapshot, default: null },
    remarks: { type: String, trim: true, maxlength: 500, default: '' },
    source: { type: String, trim: true, maxlength: 60, default: '' }, // e.g. "Admission", "Promotion", "User edit"
    refId: { type: Schema.Types.ObjectId, default: null },
    by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
studentRecordEventSchema.index({ createdAt: -1 });

module.exports = model('StudentRecordEvent', studentRecordEventSchema);
module.exports.TYPES = TYPES;
