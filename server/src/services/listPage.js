/**
 * Answer of an admin list. With ?page= (and ?limit= 5–100, default 25) only that page is read:
 * { items, total, page, pages }. Without it the whole list, { items }.
 */
async function listPage(query, reqQuery) {
  if (!reqQuery.page) return { items: await query };
  const wanted = Math.max(1, parseInt(reqQuery.page, 10) || 1);
  const limit = Math.min(100, Math.max(5, parseInt(reqQuery.limit, 10) || 25));
  const total = query.model.countDocuments(query.getFilter());
  const items = await query.skip((wanted - 1) * limit).limit(limit);
  const count = await total;
  return { items, total: count, page: wanted, pages: Math.ceil(count / limit) || 1 };
}

module.exports = { listPage };
