const HELLO_TYPE = 0x01;
const RESUME_TYPE = 0x02;
const WELCOME_TYPE = 0x81;
const REJECT_TYPE = 0x82;
const TICKET_BYTES = 16;
const TOKEN_BYTES = 16;
const WELCOME_BYTES = 32;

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
