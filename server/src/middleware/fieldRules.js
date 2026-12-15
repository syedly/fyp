/**
 * Optional field rules for admin forms (express-validator chains). Required fields are still checked by the
 * controllers; these make sure every value that IS sent has the right type, so a malformed body gets a 400
 * VALIDATION_ERROR instead of a crash or a bad document. Use inside validate(...).
 */
const { body } = require('express-validator');

const str = (field, max = 200) => body(field).optional({ values: 'null' })
  .isString().withMessage('must be text').bail()
  .isLength({ max }).withMessage(`must be at most ${max} characters`);

const id = (field) => body(field).optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id');

const ids = (field, maxItems = 100) => [
  body(field).optional({ values: 'null' }).isArray({ max: maxItems }).withMessage(`must be a list of at most ${maxItems} ids`),
  body(`${field}.*`).optional({ values: 'falsy' }).isMongoId().withMessage('must be a valid id'),
];

const strs = (field, maxLen = 500, maxItems = 100) => [
  body(field).optional({ values: 'null' }).isArray({ max: maxItems }).withMessage(`must be a list of at most ${maxItems} items`),
  body(`${field}.*`).isString().withMessage('must be text').bail().isLength({ max: maxLen }).withMessage(`must be at most ${maxLen} characters`),
];

const num = (field, min, max) => body(field).optional({ values: 'falsy' })
  .isFloat({ min, max }).withMessage(`must be a number from ${min} to ${max}`);

const date = (field) => body(field).optional({ values: 'falsy' }).isISO8601().withMessage('must be a date');

const bool = (field) => body(field).optional({ values: 'null' }).isBoolean().withMessage('must be true or false');

const status = (values) => body('status').optional({ values: 'falsy' })
  .isIn(values).withMessage(`must be one of: ${values.join(', ')}`);

/** Rejects repeated or nested query parameters (?a=1&a=2, ?a[x]=1): every filter must be a single string. */
function plainQuery(req, res, next) {
  const bad = Object.entries(req.query || {}).find(([, v]) => typeof v !== 'string');
  if (bad) {
    return res.status(400).json({
      error: `${bad[0]}: must be a single value`,
      code: 'VALIDATION_ERROR',
      details: [{ field: bad[0], location: 'query', message: 'must be a single value' }],
    });
  }
  next();
}

module.exports = { str, id, ids, strs, num, date, bool, status, plainQuery };
