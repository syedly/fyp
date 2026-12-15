const { Schema, model } = require('mongoose');

const academicSessionSchema = new Schema(
  {
    sessionId: { type: String, required: true, unique: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    status: { type: String, enum: ['Upcoming', 'Active', 'Completed', 'Archived'], default: 'Upcoming', index: true },
  },
  { timestamps: true },
);

module.exports = model('AcademicSession', academicSessionSchema);
