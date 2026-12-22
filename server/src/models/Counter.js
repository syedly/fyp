const { Schema, model } = require('mongoose');

/** Atomic sequence numbers (registration numbers etc.): findOneAndUpdate with $inc never hands out a number twice. */
const counterSchema = new Schema({ _id: { type: String, required: true }, seq: { type: Number, default: 0 } }, { versionKey: false });

counterSchema.statics.next = async function next(key) {
  const doc = await this.findOneAndUpdate({ _id: key }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
  return doc.seq;
};

module.exports = model('Counter', counterSchema);
