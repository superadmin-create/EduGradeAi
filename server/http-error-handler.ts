import type { ErrorRequestHandler } from "express";
import multer from "multer";

export const requestErrorHandler: ErrorRequestHandler = (error, req, res, next) => {
  // An invalid upload is a request error, not a reason to stop the server.
  console.error("Request failed", { method: req.method, path: req.path, code: error.code, message: error.message });
  if (res.headersSent) return next(error);
  if (error instanceof multer.MulterError) {
    const tooLarge = error.code === "LIMIT_FILE_SIZE";
    res.status(tooLarge ? 413 : 400).json({
      message: tooLarge
        ? "The file is too large. Please upload a file smaller than 10 MB."
        : "The upload could not be read. Please select one file and try again.",
    });
    return;
  }
  const status = error.status || error.statusCode || 500;
  res.status(status).json({
    message: status >= 500
      ? "The server could not complete your request. Please try again shortly."
      : error.message || "Invalid request",
  });
};
