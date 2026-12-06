import { createCredentials } from "../lib/credentials.js";
import { TEST_HOST, TEST_ORIGIN, TEST_PORT, TEST_SECRET } from "./buildTestApp.js";

const credentials = createCredentials(TEST_SECRET, TEST_PORT);

export const COOKIE_NAME = credentials.cookieName;
export const OWNER_COOKIE = credentials.signInCookie().split(";")[0] ?? "";

export function pageHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { host: TEST_HOST, ...extra };
}

export function ownerHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return pageHeaders({ cookie: OWNER_COOKIE, origin: TEST_ORIGIN, ...extra });
}
