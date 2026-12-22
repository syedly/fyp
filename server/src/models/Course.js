const { Schema, model } = require('mongoose');

const courseSchema = new Schema({
  title: { type: String, required: true },
  description: String,
  teacherId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  enrolledStudents: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  lectures: [{ type: Schema.Types.ObjectId, ref: 'Lecture' }],
  // Combined course of a merged class; archivedAt is set when the class is unmerged (kept read-only for records).
  mergedClassId: { type: Schema.Types.ObjectId, ref: 'MergedClass', default: null },
  archivedAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now },
});

module.exports = model('Course', courseSchema);
