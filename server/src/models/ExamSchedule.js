const { Schema, model } = require('mongoose');

/**
 * A university exam period: "Midterm Fall 2027 for the Faculty of Computing", "Final Exams for BSCS Weekend".
 * It is the date window students and teachers see (and the calendar shows); the individual papers stay in Exam
 * (per course offering). A schedule belongs to one term, has a type and a scope:
 *   scope.level  university | faculty | department | program | class     (+ the matching id)
 *   shift        All | Regular | Weekend                                  (regular and weekend classes can differ)
 * Status: Draft (office only) → Published (visible to the people it applies to) → Cancelled. Whether it is
 * upcoming, ongoing or completed follows from its dates. A schedule is never deleted once published: it is kept.
 */
const TYPES = ['Midterm', 'Final', 'Improvement', 'Makeup'];
const LEVELS = ['university', 'faculty', 'department', 'program', 'class'];
const SHIFTS = ['All', 'Regular', 'Weekend'];
const STATUSES = ['Draft', 'Published', 'Cancelled'];

const examScheduleSchema = new Schema(
  {
    sessionId: { type: Schema.Types.ObjectId, ref: 'AcademicSession', required: true, index: true },
    type: { type: String, enum: TYPES, required: true },
    title: { type: String, required: true, trim: true, maxlength: 150 },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    announcementDate: { type: Date, default: null },
    description: { type: String, default: '', maxlength: 1000 },
    instructions: { type: String, default: '', maxlength: 2000 },
    shift: { type: String, enum: SHIFTS, default: 'All' },
    scope: {
      level: { type: String, enum: LEVELS, default: 'university' },
      facultyId: { type: Schema.Types.ObjectId, ref: 'AcademicFaculty', default: null },
      departmentId: { type: Schema.Types.ObjectId, ref: 'Department', default: null },
      programId: { type: Schema.Types.ObjectId, ref: 'DegreeProgram', default: null },
      sectionId: { type: Schema.Types.ObjectId, ref: 'ClassSection', default: null },
    },
    status: { type: String, enum: STATUSES, default: 'Draft', index: true },
    publishedAt: Date,
    cancelledAt: Date,
    cancelReason: { type: String, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

examScheduleSchema.index({ sessionId: 1, type: 1, startDate: 1 });
examScheduleSchema.pre('validate', function check() {
  if (this.endDate < this.startDate) this.invalidate('endDate', 'must be on or after the start date');
  const lvl = this.scope?.level || 'university';
  const need = { faculty: 'facultyId', department: 'departmentId', program: 'programId', class: 'sectionId' }[lvl];
  if (need && !this.scope[need]) this.invalidate(`scope.${need}`, `choose the ${lvl} this schedule is for`);
});

module.exports = model('ExamSchedule', examScheduleSchema);
module.exports.TYPES = TYPES;
module.exports.LEVELS = LEVELS;
module.exports.SHIFTS = SHIFTS;
module.exports.STATUSES = STATUSES;
