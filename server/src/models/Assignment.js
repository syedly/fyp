const { Schema, model } = require('mongoose');

const assignmentSchema = new Schema({
  courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 200 },
  instructions: { type: String, required: true, trim: true, maxlength: 5000 },
  dueAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now },
});

module.exports = model('Assignment', assignmentSchema);
