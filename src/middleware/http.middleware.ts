import type {
  ErrorRequestHandler,
  NextFunction,
  Request,
  Response,
} from "express";
import { AppError } from "../utils/app-error.ts";
import { log, logError, withRequestLog } from "../utils/logger.ts";

let requestCounter = 0;

export function httpLogger(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  const requestId = `req-${(++requestCounter).toString(36)}`;
  const started = Date.now();
  response.locals.requestId = requestId;

  withRequestLog(requestId, () => {
    log("HTTP", `${request.method} ${request.path}`, {
      contentLength: request.headers["content-length"],
    });

    response.once("finish", () =>
      withRequestLog(requestId, () => {
        log("HTTP", "Response", {
          status: response.statusCode,
          durationMs: Date.now() - started,
        });
      }),
    );
    response.once("close", () => {
      if (!response.writableFinished) {
        withRequestLog(requestId, () => log("HTTP", "Client disconnected"));
      }
    });

    next();
  });
}

export const errorHandler: ErrorRequestHandler = (
  error: unknown,
  request: Request,
  response: Response,
  next: NextFunction,
) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  const errorStatus = (error as { statusCode?: number })?.statusCode;
  const status =
    error instanceof AppError
      ? error.statusCode
      : errorStatus && errorStatus >= 400 && errorStatus < 500
        ? errorStatus
        : 500;
  logError(
    "HTTP",
    `${request.method} ${request.originalUrl.split("?")[0]} (HTTP ${status})`,
    error,
  );
  const message = error instanceof Error ? error.message : "Request failed";
  response
    .status(status)
    .json({
      error:
        error instanceof AppError || status < 500
          ? message
          : "Internal server error",
    });
};
