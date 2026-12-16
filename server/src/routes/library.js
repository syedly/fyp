/** Library (UMS Phase 6). Mounted at /api/library. Members (students, teachers) use /books and /my. */
const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/rbac');
const { requirePermission } = require('../middleware/requirePermission');
const { plainQuery, str } = require('../middleware/fieldRules');
const { validate, body, query, idParam, text, intIn, oneOf } = require('../middleware/validate');
const l = require('../controllers/libraryController');

router.use(requireAuth, plainQuery);
const staffOrMember = (req, res, next) => (req.authUser.role === 'Admin' ? requirePermission('library.books.view', 'library.books.manage', 'library.issue.manage', 'library.fines.manage')(req, res, next) : next());
const bookRules = (optional) => [
  text('accessionNo', { max: 40, optional }), text('title', { max: 300, optional }), str('isbn', 20), str('author', 200), str('publisher', 200),
  str('category', 100), str('shelf', 50), intIn('year', 0, 3000, { optional: true }), intIn('copies', 0, 10000, { optional: true }),
];

router.get('/books', staffOrMember, validate(query('q').optional().isLength({ max: 60 }), query('category').optional().isLength({ max: 100 }), oneOf('available', ['true', 'false'], { optional: true, location: query })), l.listBooks);
router.get('/my', requireRole('Student', 'Teacher'), l.myLoans);

router.post('/books', requirePermission('library.books.manage'), validate(...bookRules(false)), l.createBook);
router.patch('/books/:id', requirePermission('library.books.manage'), validate(idParam(), ...bookRules(true)), l.updateBook);
router.delete('/books/:id', requirePermission('library.books.manage'), validate(idParam()), l.deleteBook);

router.get('/summary', requirePermission('library.books.view', 'library.issue.manage', 'library.fines.manage'), l.summary);
router.get('/members', requirePermission('library.issue.manage'), validate(query('q').optional().isLength({ max: 60 })), l.members);
const loanQuery = [oneOf('status', ['Issued', 'Returned', 'Overdue'], { optional: true, location: query }), oneOf('fine', ['Unpaid'], { optional: true, location: query }), query('userId').optional().isMongoId(), query('q').optional().isLength({ max: 60 })];
router.get('/issues', requirePermission('library.issue.manage', 'library.fines.manage', 'library.books.view'), validate(...loanQuery), l.listLoans);
router.get('/issues/export', requirePermission('library.issue.manage', 'library.fines.manage', 'library.books.view'), validate(...loanQuery), l.exportLoans);
router.post('/issues', requirePermission('library.issue.manage'), validate(body('bookId').isMongoId().withMessage('must be a valid id'), body('userId').isMongoId().withMessage('must be a valid id'), intIn('days', 1, 180, { optional: true })), l.issueBook);
router.post('/issues/:id/return', requirePermission('library.issue.manage'), validate(idParam()), l.returnBook);
router.post('/issues/:id/fine', requirePermission('library.fines.manage'), validate(idParam(), oneOf('action', ['pay', 'waive'])), l.settleFine);

module.exports = router;
