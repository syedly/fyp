// Standard error shape { error, code? }. Unexpected (500) errors are logged and, in production, hidden from the client.
function errorHandler(err, req, res, next) {
  let status = err.status || err.statusCode || 500;
  let message = err.message || 'Internal server error';
  let code = err.code;

  if (err.code === 'LIMIT_FILE_SIZE') { status = 413; message = `File is too large (max ${req.uploadLimitMb || 20} MB)`; code = 'FILE_TOO_LARGE'; }
  else if (err.name === 'MulterError') { status = 400; code = 'VALIDATION_ERROR'; }
  else if (err.type === 'entity.too.large') { message = 'Request body is too large'; code = 'BODY_TOO_LARGE'; }
  else if (err.type === 'entity.parse.failed') { message = 'Request body is not valid JSON'; code = 'VALIDATION_ERROR'; }
  // Two people saved the same thing at the same moment: a conflict, not a server fault (and no database text for the user).
  else if (err.code === 11000) { status = 409; message = 'This record already exists. Refresh the page and try again.'; code = 'DUPLICATE'; }
  else if (err.name === 'CastError' || err.name === 'ValidationError') { status = 400; code = 'VALIDATION_ERROR'; }

  if (status >= 500) {
    console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl} failed:`, err);
    if (process.env.NODE_ENV === 'production') { message = 'Internal server error'; code = undefined; }
  }
  // Only our own string codes go to the client (not e.g. Mongo's numeric error codes).
  res.status(status).json({ error: message, code: typeof code === 'string' ? code : undefined });
}

module.exports = errorHandler;
