const { Schema, model } = require('mongoose');

const lectureSchema = new Schema({
  courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
  title: { type: String, required: true },
  // 'upload' = a file stored on the server (see services/fileStorage); download via GET /api/lectures/:id/file.
  type: { type: String, enum: ['video', 'richtext', 'file', 'youtube', 'upload'], required: true },
  // 'lecture' (teaching content) or 'material' (slides, notes, handouts) — both are listed per course.
  category: { type: String, enum: ['lecture', 'material'], default: 'lecture' },
  contentUrl: String,
  richTextBody: String,
  file: {
    storedName: { type: String, select: false },
    originalName: String,
    mimeType: String,
    size: Number,
  },
  order: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
});

module.exports = model('Lecture', lectureSchema);
