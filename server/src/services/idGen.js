async function nextCodedId(Model, field, prefix, pad = 3) {
  const year = new Date().getFullYear();
  const count = await Model.countDocuments();
  const n = String(count + 1).padStart(pad, '0');
  return `${prefix}-${year}-${n}`;
}

async function nextSimpleId(Model, field, prefix, pad = 3) {
  const count = await Model.countDocuments();
  return `${prefix}-${String(count + 1).padStart(pad, '0')}`;
}

module.exports = { nextCodedId, nextSimpleId };
