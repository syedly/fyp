/**
 * Student blog (shown on the student's site once published). Owner only: every query is scoped to the author.
 * Posts are plain text, never HTML.
 */
const BlogPost = require('../models/BlogPost');

const view = (post) => ({
  id: String(post._id),
  title: post.title,
  body: post.body,
  status: post.status,
  publishedAt: post.publishedAt,
  createdAt: post.createdAt,
  updatedAt: post.updatedAt,
});

async function listMine(req, res, next) {
  try {
    const posts = await BlogPost.find({ authorId: req.user.sub }).sort({ updatedAt: -1 }).limit(200).lean();
    res.json({ posts: posts.map(view) });
  } catch (err) { next(err); }
}

async function createPost(req, res, next) {
  try {
    const published = req.body.status === 'published';
    const post = await BlogPost.create({
      authorId: req.user.sub,
      title: req.body.title.trim(),
      body: req.body.body.trim(),
      status: published ? 'published' : 'draft',
      publishedAt: published ? new Date() : null,
    });
    res.status(201).json({ post: view(post) });
  } catch (err) { next(err); }
}

async function updatePost(req, res, next) {
  try {
    const post = await BlogPost.findOne({ _id: req.params.id, authorId: req.user.sub });
    if (!post) return res.status(404).json({ error: 'Post not found', code: 'POST_NOT_FOUND' });
    if (typeof req.body.title === 'string') post.title = req.body.title.trim();
    if (typeof req.body.body === 'string') post.body = req.body.body.trim();
    if (req.body.status === 'published' && post.status !== 'published') {
      post.status = 'published';
      post.publishedAt = new Date();
    } else if (req.body.status === 'draft') {
      post.status = 'draft';
      post.publishedAt = null;
    }
    await post.save();
    res.json({ post: view(post) });
  } catch (err) { next(err); }
}

async function deletePost(req, res, next) {
  try {
    const result = await BlogPost.deleteOne({ _id: req.params.id, authorId: req.user.sub });
    if (!result.deletedCount) return res.status(404).json({ error: 'Post not found', code: 'POST_NOT_FOUND' });
    res.json({ success: true });
  } catch (err) { next(err); }
}

module.exports = { listMine, createPost, updatePost, deletePost };
