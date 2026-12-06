import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const COOKIE_LABEL = "oriel-cookie";
const KEY_LABEL = "oriel-key";
const LINK_LABEL = "oriel-link:";
const IDENTITY_LABEL = "oriel-identity:";
export const COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
const LINK_LIFETIME_SECONDS = 5 * 60;
const LINK_CLOCK_SLACK_SECONDS = 30;
const CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
const PAYLOAD_PATTERN = /^(\d{1,12}):([A-Za-z0-9_-]{22})$/;
const KEY_PROTOCOL_PREFIX = "oriel.key.";
export const KEY_HEADER = "x-oriel-key";
export const CHALLENGE_HEADER = "x-oriel-challenge";
export const PROOF_HEADER = "x-oriel-proof";

export function headerValue(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function sameValue(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}

function mac(secret: string, label: string, value: string): string {
  return createHmac("sha256", secret).update(`${label}${value}`).digest("base64url");
}

export function proofAddress(localAddress: string | undefined): string {
  if (localAddress === "127.0.0.1" || localAddress === "::ffff:127.0.0.1") return "127.0.0.1";
  if (localAddress === "::1") return "::1";
  return "*";
}

export interface Credentials {
  readonly cookieName: string;
  redeemCode(code: string, nowSeconds?: number): boolean;
  cookieMatches(cookieHeader: string | undefined): boolean;
  keyMatches(keyHeader: string | undefined): boolean;
  keyFromProtocols(protocolHeader: string | undefined): string | undefined;
  proofFor(challenge: string | undefined, localAddress: string | undefined): string | undefined;
  readonly key: string;
  signInCookie(): string;
  signOutCookie(): string;
}

export function makeLinkCode(secret: string, nowSeconds: number = Math.floor(Date.now() / 1000)): string {
  const expiry = nowSeconds + LINK_LIFETIME_SECONDS;
  const payload = Buffer.from(`${expiry}:${randomBytes(16).toString("base64url")}`).toString("base64url");
  return `${payload}.${mac(secret, LINK_LABEL, payload)}`;
}

export function createCredentials(secret: string, publicPort: number): Credentials {
  const cookieName = `oriel_${publicPort}`;
  const cookieValue = mac(secret, COOKIE_LABEL, "");
  const key = mac(secret, KEY_LABEL, "");
  const attributes = "Path=/; HttpOnly; SameSite=Strict";
  const seen = new Map<string, number>();
  return {
    cookieName,
    key,
    redeemCode(code, nowSeconds = Math.floor(Date.now() / 1000)) {
      const parts = code.split(".");
      const [payload, given] = parts;
      if (parts.length !== 2 || payload === undefined || given === undefined) return false;
      if (!sameValue(given, mac(secret, LINK_LABEL, payload))) return false;
      const fields = PAYLOAD_PATTERN.exec(Buffer.from(payload, "base64url").toString("utf8"));
      if (fields === null) return false;
      const expiry = Number(fields[1]);
      const nonce = fields[2] ?? "";
      if (expiry <= nowSeconds || expiry > nowSeconds + LINK_LIFETIME_SECONDS + LINK_CLOCK_SLACK_SECONDS) return false;
      for (const [used, until] of seen) if (until <= nowSeconds) seen.delete(used);
      if (seen.has(nonce)) return false;
      seen.set(nonce, expiry);
      return true;
    },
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
    keyMatches: (given) => given !== undefined && sameValue(given, key),
    keyFromProtocols(header) {
      if (header === undefined) return undefined;
      for (const entry of header.split(",")) {
        const trimmed = entry.trim();
        if (trimmed.startsWith(KEY_PROTOCOL_PREFIX)) return trimmed.slice(KEY_PROTOCOL_PREFIX.length);
      }
      return undefined;
    },
    proofFor: (challenge, localAddress) =>
      challenge !== undefined && CHALLENGE_PATTERN.test(challenge)
        ? mac(secret, IDENTITY_LABEL, `${challenge}:${publicPort}:${proofAddress(localAddress)}`)
        : undefined,
    signInCookie: () => `${cookieName}=${cookieValue}; ${attributes}; Max-Age=${COOKIE_MAX_AGE_SECONDS}`,
    signOutCookie: () => `${cookieName}=; ${attributes}; Max-Age=0`,
  };
}
