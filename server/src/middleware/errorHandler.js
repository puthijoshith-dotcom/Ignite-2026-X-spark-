export class ApiError extends Error {
  constructor(statusCode, message, details = null) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function notFoundHandler(req, _res, next) {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

export function errorHandler(err, _req, res, _next) {
  const statusCode = err.statusCode || (err.type === 'entity.parse.failed' ? 400 : 500);
  const message =
    err.type === 'entity.parse.failed'
      ? 'Invalid JSON in request body'
      : statusCode >= 500
        ? 'Internal server error'
        : err.message;

  if (statusCode >= 500) {
    console.error('[API Error]', err);
  }

  const payload = { error: message };
  if (err.details) {
    payload.details = err.details;
  }

  res.status(statusCode).json(payload);
}
