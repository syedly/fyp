const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const { validate, query, oneOf, idParam } = require('../middleware/validate');
const { getProducts, getProduct, downloadProduct } = require('../controllers/marketplaceController');

router.get('/products', validate(
  oneOf('type', ['textbook', 'digital-guide', 'course-access'], { optional: true, location: query }),
  query('search').optional().isString().withMessage('must be text').bail().trim().isLength({ max: 100 }).withMessage('is too long'),
), getProducts);
router.get('/products/:id', validate(idParam()), getProduct);
router.get('/products/:id/download', requireAuth, validate(idParam()), downloadProduct); // buyers only (controller)

module.exports = router;
