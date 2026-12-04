const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const Product = require('../models/Product');
const PurchaseLedger = require('../models/PurchaseLedger');

// Purchased files live outside any static folder; they are only sent by downloadProduct to buyers.
const PRODUCT_FILES_DIR = path.join(__dirname, '../../storage/products');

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

// Buyers only: streams the product's file (403 if not bought, 404 if the product has no file).
async function downloadProduct(req, res, next) {
  try {
    const product = await Product.findById(req.params.id).select('+downloadFile title');
    if (!product) return res.status(404).json({ error: 'Product not found' });
    const bought = await PurchaseLedger.exists({ userId: req.user.sub, productId: product._id, status: 'completed' });
    if (!bought) return res.status(403).json({ error: 'Buy this product to download it', code: 'NOT_PURCHASED' });
    if (!product.downloadFile) return res.status(404).json({ error: 'This product has no file to download' });

    const file = path.join(PRODUCT_FILES_DIR, path.basename(product.downloadFile)); // basename: no path traversal
    if (!fs.existsSync(file)) return res.status(404).json({ error: 'The file for this product is missing' });
    const niceName = `${product.title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'download'}${path.extname(file)}`;
    res.download(file, niceName, (err) => { if (err && !res.headersSent) next(err); });
  } catch (err) { next(err); }
}

module.exports = { getProducts, getProduct, downloadProduct };
