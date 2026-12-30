const { Schema, model } = require('mongoose');

/** One document per lock name while somebody is booking classes (services/timetableLock.js). `until` frees a lock whose server died. */
const timetableLockSchema = new Schema({
  _id: { type: String, required: true },
  owner: { type: String, required: true },
  until: { type: Date, required: true },
}, { versionKey: false });

module.exports = model('TimetableLock', timetableLockSchema);
