import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const COOKIE_LABEL = "oriel-cookie";
export const COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function sameValue(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}

export interface Credentials {
  readonly cookieName: string;
  tokenMatches(token: string): boolean;
  cookieMatches(cookieHeader: string | undefined): boolean;
  signInCookie(): string;
  signOutCookie(): string;
}

export function createCredentials(secret: string, publicPort: number): Credentials {
  const cookieName = `oriel_${publicPort}`;
  const cookieValue = createHmac("sha256", secret).update(COOKIE_LABEL).digest("base64url");
  const attributes = "Path=/; HttpOnly; SameSite=Strict";
  return {
    cookieName,
    tokenMatches: (token) => sameValue(token, secret),
    cookieMatches(header) {
      if (header === undefined) return false;
      let found = false;
      for (const part of header.split(";")) {
        const eq = part.indexOf("=");
        if (eq < 0 || part.slice(0, eq).trim() !== cookieName) continue;
        if (sameValue(part.slice(eq + 1).trim(), cookieValue)) found = true;
      }
      return found;
    },
    signInCookie: () => `${cookieName}=${cookieValue}; ${attributes}; Max-Age=${COOKIE_MAX_AGE_SECONDS}`,
    signOutCookie: () => `${cookieName}=; ${attributes}; Max-Age=0`,
  };
}
