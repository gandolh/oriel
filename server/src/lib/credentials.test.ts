import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createCredentials, proofAddress } from "./credentials.js";

const SECRET = "credentials-test-secret-credentials-test";
const CHALLENGE = "A".repeat(16);

const proof = (value: string) => createHmac("sha256", SECRET).update(`oriel-identity:${value}`).digest("base64url");

describe("the identity proof", () => {
  it("names the loopback address a connection arrived on, and * for any other", () => {
    expect(proofAddress("127.0.0.1")).toBe("127.0.0.1");
    expect(proofAddress("::ffff:127.0.0.1")).toBe("127.0.0.1");
    expect(proofAddress("::1")).toBe("::1");
    for (const other of ["172.17.0.2", "::ffff:172.17.0.2", "127.0.0.2", "0.0.0.0", "::", "", undefined]) {
      expect({ other, named: proofAddress(other) }).toEqual({ other, named: "*" });
    }
  });

  it("binds the proof to the public port and the address", () => {
    const credentials = createCredentials(SECRET, 7690);
    expect(credentials.proofFor(CHALLENGE, "127.0.0.1")).toBe(proof(`${CHALLENGE}:7690:127.0.0.1`));
    expect(credentials.proofFor(CHALLENGE, "::ffff:127.0.0.1")).toBe(proof(`${CHALLENGE}:7690:127.0.0.1`));
    expect(credentials.proofFor(CHALLENGE, "::1")).toBe(proof(`${CHALLENGE}:7690:::1`));
    expect(credentials.proofFor(CHALLENGE, "172.17.0.2")).toBe(proof(`${CHALLENGE}:7690:*`));
    const proofs = new Set([
      credentials.proofFor(CHALLENGE, "127.0.0.1"),
      credentials.proofFor(CHALLENGE, "::1"),
      credentials.proofFor(CHALLENGE, undefined),
      createCredentials(SECRET, 7691).proofFor(CHALLENGE, "127.0.0.1"),
    ]);
    expect(proofs.size).toBe(4);
  });

  it("gives no proof without a valid challenge", () => {
    const credentials = createCredentials(SECRET, 7690);
    expect(credentials.proofFor(undefined, "127.0.0.1")).toBeUndefined();
    expect(credentials.proofFor("short", "127.0.0.1")).toBeUndefined();
  });
});
