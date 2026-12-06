export const HELLO_TYPE = 0x01;
export const RESUME_TYPE = 0x02;
export const WELCOME_TYPE = 0x81;
export const REJECT_TYPE = 0x82;
export const TICKET_BYTES = 16;
export const TOKEN_BYTES = 16;
export const WELCOME_BYTES = 32;

export interface Welcome {
  token: Buffer;
  resumeWindowMs: number;
  nonce: bigint;
}

export type HandshakeReply =
  { kind: "welcome"; welcome: Welcome } | { kind: "reject"; reason: number } | { kind: "invalid" };

export function encodeHello(ticket: string): Buffer | null {
  const bytes = Buffer.from(ticket, "base64url");
  if (bytes.length !== TICKET_BYTES) return null;
  return Buffer.concat([Buffer.from([HELLO_TYPE]), bytes]);
}

export function encodeResume(token: Buffer, bytesUsed: number): Buffer {
  const message = Buffer.alloc(1 + TOKEN_BYTES + 8);
  message[0] = RESUME_TYPE;
  token.copy(message, 1, 0, TOKEN_BYTES);
  message.writeBigUInt64LE(BigInt(bytesUsed), 1 + TOKEN_BYTES);
  return message;
}

export function decodeHandshakeReply(message: Buffer): HandshakeReply {
  if (message[0] === REJECT_TYPE && message.length >= 2) return { kind: "reject", reason: message[1] ?? 0 };
  if (message[0] !== WELCOME_TYPE || message.length !== WELCOME_BYTES) return { kind: "invalid" };
  const nonce = message.readBigUInt64LE(24);
  if (nonce === 0n) return { kind: "invalid" };
  return {
    kind: "welcome",
    welcome: {
      token: Buffer.from(message.subarray(1, 1 + TOKEN_BYTES)),
      resumeWindowMs: message.readUInt32LE(20),
      nonce,
    },
  };
}
