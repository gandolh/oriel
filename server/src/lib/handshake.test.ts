import { describe, expect, it } from "vitest";
import { decodeClientHandshake, encodeReject, encodeWelcome } from "../testing/rex-wire.js";
import { decodeHandshakeReply, encodeHello, encodeResume } from "./handshake.js";

const token = Buffer.from("00112233445566778899aabbccddeeff", "hex");

describe("handshake messages", () => {
  it("encodes HELLO as 0x01 and the 16 ticket bytes", () => {
    const ticket = Buffer.from("0102030405060708090a0b0c0d0e0f10", "hex");
    const hello = encodeHello(ticket.toString("base64url"));
    expect(hello?.length).toBe(17);
    expect(hello?.[0]).toBe(0x01);
    expect(hello?.subarray(1).equals(ticket)).toBe(true);
    expect(decodeClientHandshake(hello as Buffer)).toEqual({ kind: "hello", ticket: ticket.toString("base64url") });
  });

  it("refuses a ticket that is not 16 bytes", () => {
    expect(encodeHello("AAAA")).toBeNull();
  });

  it("encodes RESUME as 25 bytes with a little-endian count", () => {
    const resume = encodeResume(token, 0x0102030405);
    expect(resume.length).toBe(25);
    expect(resume[0]).toBe(0x02);
    expect(resume.subarray(1, 17).equals(token)).toBe(true);
    expect([...resume.subarray(17)]).toEqual([5, 4, 3, 2, 1, 0, 0, 0]);
    const decoded = decodeClientHandshake(resume);
    expect(decoded).toEqual({ kind: "resume", token, bytesUsed: 0x0102030405n });
  });

  it("decodes WELCOME with the window and a bigint nonce", () => {
    const nonce = 0xfedcba9876543210n;
    const bytes = encodeWelcome({ token, resumeWindowMs: 60_000, nonce });
    expect(bytes.length).toBe(32);
    expect(bytes[0]).toBe(0x81);
    expect([...bytes.subarray(17, 20)]).toEqual([0, 0, 0]);
    const reply = decodeHandshakeReply(bytes);
    expect(reply).toEqual({ kind: "welcome", welcome: { token, resumeWindowMs: 60_000, nonce } });
  });

  it("refuses a WELCOME of the wrong size or with a zero nonce", () => {
    const good = encodeWelcome({ token, resumeWindowMs: 1, nonce: 5n });
    expect(decodeHandshakeReply(good.subarray(0, 31))).toEqual({ kind: "invalid" });
    expect(decodeHandshakeReply(Buffer.concat([good, Buffer.from([0])]))).toEqual({ kind: "invalid" });
    expect(decodeHandshakeReply(encodeWelcome({ token, resumeWindowMs: 1, nonce: 0n }))).toEqual({ kind: "invalid" });
  });

  it("decodes REJECT with its reason", () => {
    expect(decodeHandshakeReply(encodeReject(0x02))).toEqual({ kind: "reject", reason: 2 });
    expect(decodeHandshakeReply(Buffer.from([0x82]))).toEqual({ kind: "invalid" });
  });
});
