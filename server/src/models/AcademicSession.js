const { Schema, model } = require('mongoose');

const academicSessionSchema = new Schema(
  {
    sessionId: { type: String, required: true, unique: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    // A session is one term: Fall or Spring of an academic year (Fall 2027–2028 → FALL27-28, Spring → SPR27-28).
    // All program semesters (1–8) run inside it; its calendar lives on the matching Semester (term) record.
    season: { type: String, enum: ['Fall', 'Spring', null], default: null },
    // Calendar year the term starts in: Fall 2027 → 2027, Spring 2028 → 2028 (Spring belongs to the academic year before it).
    year: { type: Number, min: 2000, max: 2100, default: null },
    startYear: { type: Number, min: 2000, max: 2100, default: null }, // first year of the academic year (2027 for Fall 2027 and Spring 2028)
    description: { type: String, trim: true, maxlength: 500, default: '' },
    // New students can be admitted into this term while admissions are open.
    admissionStatus: { type: String, enum: ['Open', 'Closed'], default: 'Closed' },
    // Made by "Generate terms" or the scheduler; it stays Upcoming until the office activates it (or the previous term ends).
    generated: { type: Boolean, default: false },
    activatedAt: { type: Date, default: null },
    // Set when the session ended and its students moved to the next one (services/sessionRollover).
    rolledOverAt: { type: Date, default: null },
    rolledOverTo: { type: Schema.Types.ObjectId, ref: 'AcademicSession', default: null },
    rolloverSummary: { type: Schema.Types.Mixed, default: null },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    status: { type: String, enum: ['Upcoming', 'Active', 'Completed', 'Cancelled', 'Archived'], default: 'Upcoming', index: true },
  },
  { timestamps: true },
);

module.exports = model('AcademicSession', academicSessionSchema);
