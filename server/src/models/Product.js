const { Schema, model } = require('mongoose');

const productSchema = new Schema({
  title: { type: String, required: true },
  type: { type: String, enum: ['textbook', 'digital-guide', 'course-access'], required: true },
  description: String,
  priceCents: { type: Number, required: true },
  currency: { type: String, default: 'usd' },
  courseAccessGranted: { type: Schema.Types.ObjectId, ref: 'Course', default: null },
  createdAt: { type: Date, default: Date.now },
});

module.exports = model('Product', productSchema);
