/** /api/blog: a student's own blog posts (part of student sites; 404 while STUDENT_SITES_ENABLED is not "true"). */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { validate, body, idParam, oneOf } = require('../middleware/validate');
const { featureGate } = require('./siteStudio');
const c = require('../controllers/blogController');

const title = (optional) => (optional ? body('title').optional() : body('title'))
  .isString().withMessage('is required').bail().trim().isLength({ min: 1, max: 150 }).withMessage('must be 1–150 characters');
const text = (optional) => (optional ? body('body').optional() : body('body'))
  .isString().withMessage('is required').bail().trim().isLength({ min: 1, max: 20000 }).withMessage('must be 1–20,000 characters');

router.use(featureGate, requireAuth, requireRole('Student'));
router.get('/mine', c.listMine);
router.post('/', validate(title(false), text(false), oneOf('status', ['draft', 'published'], { optional: true })), c.createPost);
router.patch('/:id', validate(idParam(), title(true), text(true), oneOf('status', ['draft', 'published'], { optional: true })), c.updatePost);
router.delete('/:id', validate(idParam()), c.deletePost);

module.exports = router;
