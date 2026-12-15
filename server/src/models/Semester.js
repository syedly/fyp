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
    status: { type: String, enum: ['Upcoming', 'Active', 'Completed', 'Archived'], default: 'Upcoming', index: true },
  },
  { timestamps: true },
);

module.exports = model('Semester', semesterSchema);
