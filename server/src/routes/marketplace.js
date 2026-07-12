const router = require('express').Router();
const { getProducts, getProduct } = require('../controllers/marketplaceController');

router.get('/products', getProducts);
router.get('/products/:id', getProduct);

module.exports = router;
