const { Schema, model } = require('mongoose');

/** Discussion thread in one LMS course. The course teacher moderates (pin, lock, delete). */
const forumThreadSchema = new Schema(
  {
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    authorName: String,
    authorRole: String,
    title: { type: String, required: true, trim: true, maxlength: 200 },
    body: { type: String, required: true, maxlength: 10000 },
    pinned: { type: Boolean, default: false },
    locked: { type: Boolean, default: false },
    replyCount: { type: Number, default: 0 },
    lastActivityAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

forumThreadSchema.index({ courseId: 1, pinned: -1, lastActivityAt: -1 });

module.exports = model('ForumThread', forumThreadSchema);
