import { LAST_WINDOW, RexDisconnected, RexError, type RexLogger } from "../../domain/rex/index.js";
import { ApiError, errorMessage, type ApiErrorCode } from "../../lib/errors.js";

export const REX_DOWN = "Rex is not connected; Oriel keeps trying";

/** Rex's codes for a refused window or block call, in Oriel's code and words. */
const LAYOUT_REFUSALS = new Map<string, [ApiErrorCode, string]>([
  ["session_not_found", ["not_found", "Rex has no such session"]],
  ["not_found", ["not_found", "Rex has no such tab or pane in this session"]],
  ["bad_request", ["bad_request", "Rex can't read that request"]],
  ["conflict", ["conflict", "Rex can't do that now: the session is changing, or it is at Rex's limit"]],
  [LAST_WINDOW, ["last_window", "This is the session's last tab, and a session without one can't be shown"]],
]);

function unknownFailure(err: unknown, logger: RexLogger): ApiError {
  logger.error(`a sessions call to Rex failed: ${errorMessage(err)}`);
  return new ApiError("internal", "Rex refused the request; see Oriel's log");
}

export function sessionFailure(err: unknown, logger: RexLogger): ApiError {
  if (err instanceof ApiError) return err;
  if (err instanceof RexDisconnected) return new ApiError("unavailable", REX_DOWN);
  if (err instanceof RexError) {
    if (err.code === "session_not_found" || err.code === "not_found") {
      return new ApiError("not_found", "Rex has no such session");
    }
    if (err.code === "conflict") return new ApiError("conflict", err.message);
  }
  return unknownFailure(err, logger);
}

/** What the page is told of a window or block call that failed. Rex's own words go to the log only. */
export function layoutFailure(err: unknown, logger: RexLogger): ApiError {
  if (err instanceof RexDisconnected) return new ApiError("unavailable", REX_DOWN);
  const refusal = err instanceof RexError ? LAYOUT_REFUSALS.get(err.code) : undefined;
  if (!refusal) return unknownFailure(err, logger);
  logger.info(`Rex refused a window or block call: ${errorMessage(err)}`);
  return new ApiError(...refusal);
}
