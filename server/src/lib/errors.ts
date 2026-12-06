export type ApiErrorCode = "bad_request" | "not_found" | "internal";

export const STATUS_OF: Record<ApiErrorCode, number> = {
  bad_request: 400,
  not_found: 404,
  internal: 500,
};

export class ApiError extends Error {
  readonly code: ApiErrorCode;

  constructor(code: ApiErrorCode, message: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
  }
}
