const { body, param, query, validationResult } = require('express-validator');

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
      const details = result.array({ onlyFirstError: true }).map((e) => ({ field: e.path, location: e.location, message: e.msg }));
      res.status(400).json({ error: `${details[0].field}: ${details[0].message}`, code: 'VALIDATION_ERROR', details });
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

module.exports = { validate, body, param, query, idParam, optionalId, text, oneOf, intIn, httpUrl };
