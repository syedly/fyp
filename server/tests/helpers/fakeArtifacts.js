// In-memory collections for API tests (Artifact, SubAgentRun). Documents are built with the real schema
// (defaults and validation), and every filter is first sanitized and cast exactly as Mongoose does with
// app.js's sanitizeFilter, so an untrusted operator fails here as it would in production.
const mongoose = require('mongoose');
const Artifact = require('../../src/models/Artifact');
const AuditLog = require('../../src/models/AuditLog');
const authCache = require('../../src/services/authCache');

// These tests run without a database: requireAuth reads the account of every test token (role Student) from here,
// and the audit log is not written.
authCache.lookup = async (userId) => ({ _id: userId, name: 'Test Student', role: 'Student', status: 'Active' });
AuditLog.create = async () => null;

// Mongoose's own find (tests replace Model.find), so filters are cast by the real query code.
function castLike(Model, filter) {
  return mongoose.Model.find.call(Model).cast(Model, mongoose.sanitizeFilter(filter));
}

function castLikeTheApp(filter) {
  return castLike(Artifact, filter);
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function same(actual, expected) {
  if (expected === null) return actual == null;
  return String(actual) === String(expected);
}

// The values at a dotted path; through arrays, the values of every element ("sharedWith.userId").
function valuesAt(value, path) {
  const [head, ...rest] = path.split('.');
  const next = value?.[head];
  if (!rest.length) return [next];
  if (Array.isArray(next)) return next.flatMap((item) => valuesAt(item, rest.join('.')));
  return valuesAt(next, rest.join('.'));
}

// As MongoDB compares them: a field holding an array matches through any of its elements.
function candidates(doc, key) {
  return valuesAt(doc, key).flatMap((value) => (Array.isArray(value) ? [value, ...value] : [value]));
}

function matches(doc, filter) {
  return Object.entries(filter).every(([key, condition]) => {
    if (key === '$or') return condition.some((branch) => matches(doc, branch));
    if (key === '$and') return condition.every((branch) => matches(doc, branch));
    const values = candidates(doc, key);
    const isOperator = condition && typeof condition === 'object' && !Array.isArray(condition)
      && Object.keys(condition).some((name) => name.startsWith('$'));
    if (!isOperator) return values.some((value) => same(value, condition));
    return Object.entries(condition).every(([operator, argument]) => {
      switch (operator) {
        case '$in': return values.some((value) => argument.some((item) => same(value, item)));
        case '$nin': return !values.some((value) => argument.some((item) => same(value, item)));
        case '$ne': return !values.some((value) => same(value, argument));
        case '$options': return true;
        case '$regex': {
          const pattern = new RegExp(argument, condition.$options);
          return values.some((value) => typeof value === 'string' && pattern.test(value));
        }
        case '$elemMatch': {
          const [array] = valuesAt(doc, key);
          return Array.isArray(array) && array.some((item) => matches(item, argument));
        }
        default: throw new Error(`The fake Artifact store does not support ${operator} on ${key}.`);
      }
    });
  });
}

// "sharedWith.$.permission": the element of sharedWith that the filter matched.
function positionalIndex(row, arrayField, filter) {
  const [key, wanted] = Object.entries(filter).find(([name]) => name.startsWith(`${arrayField}.`)) || [];
  if (!key) throw new Error(`The fake Artifact store needs a filter on ${arrayField} for a positional update.`);
  const property = key.slice(arrayField.length + 1);
  return (row[arrayField] || []).findIndex((item) => same(item[property], wanted));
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

async function validated(Model, fields) {
  const doc = new Model(fields);
  await doc.validate();
  return plain(doc.toObject());
}

// "steps: { $each, $slice }" or a single value.
function pushed(current, value) {
  if (value && typeof value === 'object' && Array.isArray(value.$each)) {
    const next = [...current, ...value.$each];
    return value.$slice < 0 ? next.slice(value.$slice) : next;
  }
  return [...current, value];
}

function useFakeCollection(t, Model, { isDuplicate = () => false } = {}) {
  const rows = [];
  const find = (filter) => rows.find((row) => matches(row, castLike(Model, filter)));

  t.mock.method(Model, 'find', (filter) => query(() => rows.filter((row) => matches(row, castLike(Model, filter)))));
  t.mock.method(Model, 'findOne', (filter) => query(() => find(filter)));
  t.mock.method(Model, 'countDocuments', async (filter) => rows.filter((row) => matches(row, castLike(Model, filter))).length);
  t.mock.method(Model, 'exists', async (filter) => {
    const row = find(filter);
    return row ? { _id: row._id } : null;
  });
  t.mock.method(Model, 'create', async (fields) => {
    const now = new Date().toISOString();
    const row = { ...(await validated(Model, fields)), createdAt: now, updatedAt: now };
    if (isDuplicate(row, rows)) throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
    rows.push(row);
    return { ...plain(row), toObject: () => plain(row) };
  });
  t.mock.method(Model, 'findOneAndUpdate', (filter, update, options = {}) => query(async () => {
    const cast = castLike(Model, filter);
    const row = rows.find((candidate) => matches(candidate, cast));
    if (!row) return null;
    const next = plain(row);
    for (const [field, value] of Object.entries(plain(update.$set || {}))) {
      if (field.includes('.$.')) {
        const [arrayField, property] = field.split('.$.');
        next[arrayField][positionalIndex(next, arrayField, cast)][property] = value;
      } else {
        next[field] = value;
      }
    }
    for (const [field, amount] of Object.entries(update.$inc || {})) next[field] += amount;
    for (const [field, value] of Object.entries(plain(update.$push || {}))) next[field] = pushed(next[field] || [], value);
    for (const [field, condition] of Object.entries(plain(update.$pull || {}))) {
      next[field] = (next[field] || []).filter((item) => !matches(item, condition));
    }
    const updatedAt = options.timestamps === false ? row.updatedAt : new Date().toISOString();
    Object.assign(row, await validated(Model, next), { createdAt: row.createdAt, updatedAt });
    return row;
  }));
  t.mock.method(Model, 'findOneAndDelete', (filter) => query(() => {
    const row = find(filter);
    if (row) rows.splice(rows.indexOf(row), 1);
    return row || null;
  }));
  return rows;
}

function useFakeArtifacts(t) {
  return useFakeCollection(t, Artifact, {
    // The unique index on a saved chat message.
    isDuplicate: (row, rows) => row.messageIndex !== undefined && rows.some((other) => (
      same(other.userId, row.userId) && same(other.threadId, row.threadId) && other.messageIndex === row.messageIndex
    )),
  });
}

module.exports = { castLike, castLikeTheApp, useFakeArtifacts, useFakeCollection };
