const { Schema, model } = require('mongoose');

/** A library title with a number of copies; `available` drops on issue and rises on return. */
const bookSchema = new Schema(
  {
    accessionNo: { type: String, required: true, unique: true, trim: true },
    isbn: { type: String, trim: true, default: '' },
    title: { type: String, required: true, trim: true, maxlength: 300 },
    author: { type: String, trim: true, maxlength: 200, default: '' },
    publisher: { type: String, trim: true, maxlength: 200, default: '' },
    year: { type: Number, min: 0, max: 3000 },
    category: { type: String, trim: true, maxlength: 100, default: 'General' },
    shelf: { type: String, trim: true, maxlength: 50, default: '' },
    copies: { type: Number, required: true, min: 0, max: 10000, default: 1 },
    available: { type: Number, required: true, min: 0, default: 1 },
  },
  { timestamps: true },
);

bookSchema.index({ title: 'text', author: 'text', isbn: 'text' });

module.exports = model('Book', bookSchema);
