const { Schema, model } = require('mongoose');

const forumPostSchema = new Schema(
  {
    threadId: { type: Schema.Types.ObjectId, ref: 'ForumThread', required: true, index: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    authorName: String,
    authorRole: String,
    body: { type: String, required: true, maxlength: 10000 },
  },
  { timestamps: true },
);

forumPostSchema.index({ threadId: 1, createdAt: 1 });

module.exports = model('ForumPost', forumPostSchema);
