function errorHandler(err, req, res, next) {
  const status = err.status || 500;
  const message = err.message || 'Internal server error';
  res.status(status).json({ error: message, code: err.code || undefined });
}

module.exports = errorHandler;
