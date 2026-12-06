import { createHmac, randomBytes } from "node:crypto";

export const LINK_LABEL = "oriel-link:";
const IDENTITY_LABEL = "oriel-identity:";
export const LINK_LIFETIME_SECONDS = 5 * 60;

export function mac(secret: string, label: string, value: string): string {
  return createHmac("sha256", secret).update(`${label}${value}`).digest("base64url");
}

export function makeLinkCode(secret: string, nowSeconds: number = Math.floor(Date.now() / 1000)): string {
  const expiry = nowSeconds + LINK_LIFETIME_SECONDS;
  const payload = Buffer.from(`${expiry}:${randomBytes(16).toString("base64url")}`).toString("base64url");
  return `${payload}.${mac(secret, LINK_LABEL, payload)}`;
}

export function identityProof(secret: string, challenge: string, port: number, where: string): string {
  return mac(secret, IDENTITY_LABEL, `${challenge}:${port}:${where}`);
}
