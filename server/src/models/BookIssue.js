const { Schema, model } = require('mongoose');

/**
 * One copy of a book lent to a student or teacher. The late fine (per day after the due date, from
 * System Settings) runs until the book is returned, then is frozen in `fine`; it can be paid or waived.
 */
const bookIssueSchema = new Schema(
  {
    bookId: { type: Schema.Types.ObjectId, ref: 'Book', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    issuedAt: { type: Date, default: Date.now },
    dueAt: { type: Date, required: true, index: true },
    returnedAt: { type: Date, default: null },
    finePerDay: { type: Number, default: 0, min: 0 },
    fine: { type: Number, default: 0, min: 0 },
    fineStatus: { type: String, enum: ['None', 'Unpaid', 'Paid', 'Waived'], default: 'None' },
    status: { type: String, enum: ['Issued', 'Returned'], default: 'Issued', index: true },
    issuedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    returnedTo: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

module.exports = model('BookIssue', bookIssueSchema);
