const { Schema, model } = require('mongoose');

/** Admin portal schedule items (right-rail / dashboard). */
const adminAgendaSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    time: { type: String, required: true, trim: true, maxlength: 32 },
    meta: { type: String, trim: true, maxlength: 120, default: '' },
    day: { type: Number, min: 0, max: 6, default: null }, // null = every day / one-off listed always
    accent: { type: String, enum: ['teal', 'blue', 'amber', 'navy'], default: 'teal' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

module.exports = model('AdminAgenda', adminAgendaSchema);
