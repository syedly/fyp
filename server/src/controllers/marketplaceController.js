const mongoose = require('mongoose');
const Product = require('../models/Product');

async function getProducts(req, res, next) {
  try {
    const { type, search } = req.query;
    const filter = {};
    if (type) filter.type = type;
    // Escape regex characters so a search can't run an arbitrary (or very slow) pattern.
    if (search) filter.title = mongoose.trusted({ $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' });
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
