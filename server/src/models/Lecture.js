const { Schema, model } = require('mongoose');

const lectureSchema = new Schema({
  courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
  title: { type: String, required: true },
  type: { type: String, enum: ['video', 'richtext', 'file', 'youtube'], required: true },
  contentUrl: String,
  richTextBody: String,
  order: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
});

module.exports = model('Lecture', lectureSchema);
