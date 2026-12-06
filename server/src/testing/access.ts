import { KEY_HEADER } from "@oriel/shared";
import { createCredentials } from "../lib/credentials.js";
import { makeLinkCode } from "../lib/signing.js";
import { TEST_HOST, TEST_ORIGIN, TEST_PORT, TEST_SECRET } from "./buildTestApp.js";

const credentials = createCredentials(TEST_SECRET, TEST_PORT);

export const COOKIE_NAME = credentials.cookieName;
export const OWNER_KEY = credentials.key;
export const OWNER_COOKIE = credentials.signInCookie().split(";")[0] ?? "";

export function pageHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { host: TEST_HOST, ...extra };
}

export function codeFor(nowSeconds?: number): string {
  return makeLinkCode(TEST_SECRET, nowSeconds);
}

export function ownerHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return pageHeaders({ cookie: OWNER_COOKIE, [KEY_HEADER]: OWNER_KEY, origin: TEST_ORIGIN, ...extra });
}

export function cookieOnlyHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const { [KEY_HEADER]: _key, ...headers } = ownerHeaders(extra);
  return headers;
}

export function keyOnlyHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const { cookie: _cookie, ...headers } = ownerHeaders(extra);
  return headers;
}
