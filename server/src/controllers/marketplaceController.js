const Product = require('../models/Product');

async function getProducts(req, res, next) {
  try {
    const { type, search } = req.query;
    const filter = {};
    if (type) filter.type = type;
    if (search) filter.title = { $regex: search, $options: 'i' };
    const products = await Product.find(filter);
    res.json({ products });
  } catch (err) { next(err); }
}

async function getProduct(req, res, next) {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ error: 'Product not found' });
    res.json({ product });
  } catch (err) { next(err); }
}

module.exports = { getProducts, getProduct };
