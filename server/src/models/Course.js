const { Schema, model } = require('mongoose');

const courseSchema = new Schema({
  title: { type: String, required: true },
  description: String,
  teacherId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  enrolledStudents: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  lectures: [{ type: Schema.Types.ObjectId, ref: 'Lecture' }],
  createdAt: { type: Date, default: Date.now },
});

module.exports = model('Course', courseSchema);
