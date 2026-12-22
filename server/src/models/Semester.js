const { Schema, model } = require('mongoose');

const semesterSchema = new Schema(
  {
    semesterId: { type: String, required: true, unique: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    sessionId: { type: Schema.Types.ObjectId, ref: 'AcademicSession', required: true, index: true },
    semesterNumber: { type: Number, default: 1, min: 1, max: 20 },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    registrationStart: { type: Date, default: null },
    registrationEnd: { type: Date, default: null },
    // Academic calendar (spec v2): 14 teaching weeks by default; weeks 1..midtermEndWeek are the midterm period.
    totalWeeks: { type: Number, default: 14, min: 1, max: 30 },
    midtermEndWeek: { type: Number, default: 7, min: 1, max: 29 },
    midtermExamStart: { type: Date, default: null },
    midtermExamEnd: { type: Date, default: null },
    finalExamStart: { type: Date, default: null },
    finalExamEnd: { type: Date, default: null },
    // University holidays and exam preparation days: no regular classes; makeup classes cannot be booked on them.
    holidays: [{ _id: false, date: { type: Date, required: true }, name: { type: String, trim: true, maxlength: 120, default: 'Holiday' } }],
    prepDays: [{ _id: false, date: { type: Date, required: true }, name: { type: String, trim: true, maxlength: 120, default: 'Exam preparation' } }],
    status: { type: String, enum: ['Upcoming', 'Active', 'Completed', 'Cancelled', 'Archived'], default: 'Upcoming', index: true },
  },
  { timestamps: true },
);

module.exports = model('Semester', semesterSchema);
