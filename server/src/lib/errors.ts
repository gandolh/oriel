export type ApiErrorCode =
  | "bad_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "last_window"
  | "folder_not_listed"
  | "folder_missing"
  | "folder_taken"
  | "misdirected"
  | "internal"
  | "unavailable";

export const STATUS_OF: Record<ApiErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  last_window: 409,
  folder_not_listed: 404,
  folder_missing: 409,
  folder_taken: 409,
  misdirected: 421,
  internal: 500,
  unavailable: 503,
};

export class ApiError extends Error {
  readonly code: ApiErrorCode;

  constructor(code: ApiErrorCode, message: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
  }
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
