const { Schema, model } = require('mongoose');

/**
 * Every roll number ever issued. The unique index on `roll` is the database-level guarantee that no roll number is used
 * twice, anywhere, ever: a deleted, withdrawn or graduated student's number stays here and cannot be handed out again.
 * A corrected roll number adds a new row and marks the old one `replacedBy`.
 */
const rollNumberLedgerSchema = new Schema(
  {
    roll: { type: String, required: true, unique: true, uppercase: true, trim: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    batchId: { type: Schema.Types.ObjectId, ref: 'AdmissionBatch', default: null },
    replacedBy: { type: String, default: null },
    reason: { type: String, trim: true, maxlength: 300, default: '' },
    issuedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

module.exports = model('RollNumberLedger', rollNumberLedgerSchema);
