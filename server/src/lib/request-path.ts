import { ApiError } from "./errors.js";

export const UNREADABLE_PATH = "The request path cannot be decoded";

export function decodedPath(target: string): string {
  if (!target.startsWith("/")) throw new ApiError("bad_request", "The request target must be a path");
  const raw = target.split(/[?#]/, 1)[0] ?? "";
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new ApiError("bad_request", UNREADABLE_PATH);
  }
}

export function isApiPath(path: string | undefined): boolean {
  const lower = path?.toLowerCase();
  return lower === "/api" || (lower?.startsWith("/api/") ?? false);
}
