function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  const message = err.publicMessage || "Something went wrong";

  if (err.name === "ValidationError" || err.name === "CastError") {
    return res.status(400).json({ message, error: err.message });
  }
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || {})[0] || "value";
    return res.status(409).json({ message, error: `That ${field} already exists` });
  }
  if (err.status && err.status < 500) {
    return res.status(err.status).json({ message, error: err.message });
  }

  console.error(err);
  return res.status(500).json({ message, error: "Internal Server Error" });
}

module.exports = errorHandler;