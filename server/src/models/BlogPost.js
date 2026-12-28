const { Schema, model } = require('mongoose');

/**
 * A student's blog post. Plain text (paragraphs separated by blank lines), never HTML, so it can be shown anywhere
 * safely. Only published posts appear on the student's site (as verified LMS data).
 */
const blogPostSchema = new Schema({
  authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 150 },
  body: { type: String, required: true, maxlength: 20000 },
  status: { type: String, enum: ['draft', 'published'], default: 'draft', index: true },
  publishedAt: { type: Date, default: null },
}, { timestamps: true });

blogPostSchema.index({ authorId: 1, updatedAt: -1 });

module.exports = model('BlogPost', blogPostSchema);
