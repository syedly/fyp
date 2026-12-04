const router = require('express').Router();
const { validate, query, oneOf, idParam } = require('../middleware/validate');
const { getProducts, getProduct } = require('../controllers/marketplaceController');

router.get('/products', validate(
  oneOf('type', ['textbook', 'digital-guide', 'course-access'], { optional: true, location: query }),
  query('search').optional().isString().withMessage('must be text').bail().trim().isLength({ max: 100 }).withMessage('is too long'),
), getProducts);
router.get('/products/:id', validate(idParam()), getProduct);

module.exports = router;
