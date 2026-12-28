const Counter = require('../models/Counter');

/**
 * Next number of a readable id (FAC-2026-005, OFF-120). It is one above the highest number in use, so a deleted record
 * never makes the next one collide, and the counter is moved atomically, so records created at the same moment differ.
 */
async function nextNumber(Model, field, prefix) {
  const [count, [top]] = await Promise.all([
    Model.countDocuments(),
    Model.aggregate([
      { $match: { [field]: { $regex: `^${prefix}-\\d{1,9}$` } } },
      { $group: { _id: null, max: { $max: { $toInt: { $arrayElemAt: [{ $split: [`$${field}`, '-'] }, -1] } } } } },
    ]),
  ]);
  const used = Math.max(count, top?.max || 0);
  const counter = await Counter.findOneAndUpdate(
    { _id: `${Model.modelName}.${prefix}` },
    [{ $set: { seq: { $add: [{ $max: [{ $ifNull: ['$seq', 0] }, used] }, 1] } } }],
    { upsert: true, returnDocument: 'after', updatePipeline: true },
  );
  return counter.seq;
}

async function nextCodedId(Model, field, prefix, pad = 3) {
  return nextSimpleId(Model, field, `${prefix}-${new Date().getFullYear()}`, pad);
}

async function nextSimpleId(Model, field, prefix, pad = 3) {
  return `${prefix}-${String(await nextNumber(Model, field, prefix)).padStart(pad, '0')}`;
}

module.exports = { nextCodedId, nextSimpleId };
