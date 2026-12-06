import {
  HELLO_TYPE,
  REJECT_TYPE,
  RESUME_TYPE,
  TICKET_BYTES,
  TOKEN_BYTES,
  WELCOME_BYTES,
  WELCOME_TYPE,
  type Welcome,
} from "../lib/handshake.js";

export function encodeWelcome(welcome: Welcome): Buffer {
  const message = Buffer.alloc(WELCOME_BYTES);
  message[0] = WELCOME_TYPE;
  welcome.token.copy(message, 1, 0, TOKEN_BYTES);
  message.writeUInt32LE(welcome.resumeWindowMs, 20);
  message.writeBigUInt64LE(welcome.nonce, 24);
  return message;
}

export function encodeReject(reason: number): Buffer {
  return Buffer.from([REJECT_TYPE, reason]);
}

export function decodeClientHandshake(
  message: Buffer,
): { kind: "hello"; ticket: string } | { kind: "resume"; token: Buffer; bytesUsed: bigint } | { kind: "invalid" } {
  if (message[0] === HELLO_TYPE && message.length >= 1 + TICKET_BYTES) {
    return { kind: "hello", ticket: message.subarray(1, 1 + TICKET_BYTES).toString("base64url") };
  }
  if (message[0] === RESUME_TYPE && message.length >= 1 + TOKEN_BYTES + 8) {
    return {
      kind: "resume",
      token: Buffer.from(message.subarray(1, 1 + TOKEN_BYTES)),
      bytesUsed: message.readBigUInt64LE(1 + TOKEN_BYTES),
    };
  }
  return { kind: "invalid" };
}

export function encodeRex1(nonce: bigint, message: Record<string, unknown>): Buffer {
  return Buffer.from(`\x1b_rex1;${nonce.toString()};${JSON.stringify(message)}\x1b\\`, "utf8");
}
