// An in-memory Artifact collection for API tests. Documents are built with the real schema
// (defaults and validation), and every filter is first sanitized and cast exactly as Mongoose
// does with app.js's sanitizeFilter, so an untrusted operator fails here as it would in production.
const mongoose = require('mongoose');
const Artifact = require('../../src/models/Artifact');

const realFind = Artifact.find.bind(Artifact);

function castLikeTheApp(filter) {
  return realFind().cast(Artifact, mongoose.sanitizeFilter(filter));
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function same(actual, expected) {
  if (expected === null) return actual == null;
  return String(actual) === String(expected);
}

function matches(doc, filter) {
  return Object.entries(filter).every(([key, condition]) => {
    if (key === '$or') return condition.some((branch) => matches(doc, branch));
    const value = doc[key];
    const isOperator = condition && typeof condition === 'object'
      && Object.keys(condition).some((name) => name.startsWith('$'));
    if (!isOperator) return same(value, condition);
    if ('$in' in condition) return condition.$in.some((item) => same(value, item));
    if ('$regex' in condition) {
      const pattern = new RegExp(condition.$regex, condition.$options);
      return Array.isArray(value) ? value.some((item) => pattern.test(item)) : pattern.test(value || '');
    }
    throw new Error(`The fake Artifact store does not support the filter on ${key}.`);
  });
}

function query(run) {
  const state = { excluded: [], sort: null, limit: Infinity };
  const result = async () => {
    const rows = await run();
    if (!Array.isArray(rows)) return rows ? plain(rows) : rows;
    const sorted = state.sort?.updatedAt === -1
      ? [...rows].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      : rows;
    return sorted.slice(0, state.limit).map((row) => {
      const copy = plain(row);
      for (const field of state.excluded) delete copy[field];
      return copy;
    });
  };
  const chain = {
    select(fields) {
      if (typeof fields === 'string') {
        state.excluded.push(...fields.split(/\s+/).filter((f) => f.startsWith('-')).map((f) => f.slice(1)));
      }
      return chain;
    },
    sort(spec) { state.sort = spec; return chain; },
    limit(count) { state.limit = count; return chain; },
    lean() { return chain; },
    then(resolve, reject) { return Promise.resolve().then(result).then(resolve, reject); },
    catch(reject) { return chain.then(undefined, reject); },
  };
  return chain;
}

async function validated(fields) {
  const doc = new Artifact(fields);
  await doc.validate();
  return plain(doc.toObject());
}

function useFakeArtifacts(t) {
  const rows = [];
  const find = (filter) => rows.find((row) => matches(row, castLikeTheApp(filter)));

  t.mock.method(Artifact, 'find', (filter) => query(() => rows.filter((row) => matches(row, castLikeTheApp(filter)))));
  t.mock.method(Artifact, 'findOne', (filter) => query(() => find(filter)));
  t.mock.method(Artifact, 'exists', async (filter) => {
    const row = find(filter);
    return row ? { _id: row._id } : null;
  });
  t.mock.method(Artifact, 'create', async (fields) => {
    const now = new Date().toISOString();
    const row = { ...(await validated(fields)), createdAt: now, updatedAt: now };
    const duplicate = row.messageIndex !== undefined && rows.some((other) => (
      same(other.userId, row.userId) && same(other.threadId, row.threadId) && other.messageIndex === row.messageIndex
    ));
    if (duplicate) throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
    rows.push(row);
    return { ...plain(row), toObject: () => plain(row) };
  });
  t.mock.method(Artifact, 'findOneAndUpdate', (filter, update) => query(async () => {
    const row = find(filter);
    if (!row) return null;
    const next = { ...row, ...plain(update.$set || {}) };
    for (const [field, amount] of Object.entries(update.$inc || {})) next[field] += amount;
    Object.assign(row, await validated(next), { createdAt: row.createdAt, updatedAt: new Date().toISOString() });
    return row;
  }));
  t.mock.method(Artifact, 'findOneAndDelete', (filter) => query(() => {
    const row = find(filter);
    if (row) rows.splice(rows.indexOf(row), 1);
    return row || null;
  }));
  return rows;
}

module.exports = { castLikeTheApp, useFakeArtifacts };
