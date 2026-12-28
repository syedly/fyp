const { body, param, query, validationResult } = require('express-validator');

// Words for field names whose plain form would read oddly in a message.
const FIELD_LABELS = {
  q: 'Search', dob: 'Date of birth', cnic: 'CNIC', gpa: 'GPA', cgpa: 'CGPA', url: 'Link', ids: 'Selection', creditHours: 'Credit hours',
};

/** "departmentId" → "Department", "chapters[0].title" → "Title", "studentIds" → "Students". */
function fieldLabel(path) {
  const last = String(path || '').split('.').pop().replace(/\[\d+\]$/, '');
  if (!last || /^\d+$/.test(last)) return 'This value';
  if (FIELD_LABELS[last]) return FIELD_LABELS[last];
  const words = last.replace(/Ids$/, 's').replace(/(.)Id$/, '$1').replace(/_/g, ' ')
    .replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** One failed check as a sentence for the person using the app (details keep the exact field and rule). */
function readableError(e) {
  if (e.location === 'params' && e.msg === 'must be a valid id') return 'This page or record could not be found. The link may be incomplete.';
  const label = fieldLabel(e.path);
  let msg = String(e.msg || 'is not valid');
  if (msg === 'must be a valid id') msg = 'is not a valid choice. Please choose it again';
  // A length limit reported as "is required" although something was typed.
  if (msg === 'is required' && typeof e.value === 'string' && e.value.trim()) msg = 'is too short or too long';
  const joined = /^(must|is|are|cannot|can|contains|has)\b/.test(msg) ? `${label} ${msg}` : `${label}: ${msg}`;
  return /[.!?]$/.test(joined) ? joined : `${joined}.`;
}

/**
 * Runs express-validator chains, then answers 400 { error, code: 'VALIDATION_ERROR', details } if any failed.
 * Usage: router.post('/x', requireAuth, validate(body('title').isString()), handler)
 */
function validate(...chains) {
  return [
    ...chains.flat(),
    (req, res, next) => {
      const result = validationResult(req);
      if (result.isEmpty()) return next();
      const failed = result.array({ onlyFirstError: true });
      const details = failed.map((e) => ({ field: e.path, location: e.location, message: e.msg }));
      res.status(400).json({ error: readableError(failed[0]), code: 'VALIDATION_ERROR', details });
    },
  ];
}

// Common building blocks.
const idParam = (name = 'id') => param(name).isMongoId().withMessage('must be a valid id');
const optionalId = (field) => body(field).optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id');
const text = (field, { min = 1, max = 200, optional = false } = {}) => {
  const chain = body(field);
  return (optional ? chain.optional() : chain.exists().withMessage('is required'))
    .isString().withMessage('must be text')
    .bail()
    .trim()
    .isLength({ min, max }).withMessage(`must be ${min}–${max} characters`);
};
const oneOf = (field, values, { optional = false, location = body } = {}) => {
  const chain = location(field);
  return (optional ? chain.optional() : chain.exists().withMessage('is required'))
    .isIn(values).withMessage(`must be one of: ${values.join(', ')}`);
};
const intIn = (field, min, max, { optional = false, location = body } = {}) => {
  const chain = location(field);
  return (optional ? chain.optional({ values: 'falsy' }) : chain.exists().withMessage('is required'))
    .isInt({ min, max }).withMessage(`must be a whole number from ${min} to ${max}`)
    .toInt();
};
const httpUrl = (field, { optional = true } = {}) => {
  const chain = body(field);
  return (optional ? chain.optional({ values: 'falsy' }) : chain.exists().withMessage('is required'))
    .isString().withMessage('must be text')
    .bail()
    .isLength({ max: 2000 }).withMessage('is too long')
    .isURL({ protocols: ['http', 'https'], require_protocol: true }).withMessage('must be an http(s) link');
};

module.exports = { validate, readableError, body, param, query, idParam, optionalId, text, oneOf, intIn, httpUrl };
