// What the spike needs from Rex: throwaway sessions labelled oriel-test-, the control connection, the data stream
// split at the snapshot's end, and the format reads. Touches no session it did not make.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import WebSocket from "ws";
import { Rex1Splitter, type Rex1Message } from "../../../server/src/lib/rex1.ts";

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const socketPath = (): string => process.env.REX_SOCKET ?? `${process.env.XDG_RUNTIME_DIR ?? ""}/rex/server.sock`;
const rex = (...args: string[]): string => execFileSync("rex", args, { encoding: "utf8" });

export type Session = { label: string; sessionId: string; blockId: string };
const made: string[] = [];

// A bash with no startup files and a plain prompt, so nothing personal reaches the screen.
export function newSession(name: string): Session {
  const label = `oriel-test-18-${name}-${randomBytes(3).toString("hex")}`;
  const out = JSON.parse(
    rex("new", label, "--json", "--cwd", tmpdir(), "--shell", "none", "--env", "PS1=$ ", "--env", "TERM=xterm-256color", "--", "bash", "--noprofile", "--norc", "-i"),
  ) as { session_id: string; initial_windows: { block_ids: string[] }[] };
  made.push(label);
  return { label, sessionId: out.session_id, blockId: out.initial_windows[0]!.block_ids[0]! };
}

export function type(s: Session, text: string, enter = true): void {
  rex("send", "-s", s.label, text);
  if (enter) rex("send-key", "-s", s.label, "enter");
}

// Kills only the sessions this process made, and checks none is left.
export function killSessions(): void {
  for (const label of made.splice(0)) {
    try {
      rex("kill", label);
    } catch (err) {
      console.error(`could not kill ${label}: ${String(err)}`);
    }
  }
}
export function leftover(): string[] {
  const { sessions } = JSON.parse(rex("ls", "--json")) as { sessions: { label: string }[] };
  return sessions.map((s) => s.label).filter((l) => l.startsWith("oriel-test-18-"));
}

export type Control = { call: (method: string, payload?: unknown) => Promise<any>; close: () => void };

export async function control(): Promise<Control> {
  const ws = new WebSocket(`ws+unix://${socketPath()}:/api/control`, "rex.control.v1");
  let next = 1;
  const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  await new Promise<void>((resolve, reject) => {
    ws.on("open", () =>
      ws.send(
        JSON.stringify({
          type: "hello",
          api_revision: 31,
          client: { kind: "app", platform: "web", name: "oriel-spike-18", version: "0.0.0" },
        }),
      ),
    );
    ws.on("message", (raw) => {
      const m = JSON.parse(raw.toString()) as { type: string; id?: string; error?: unknown; payload?: unknown };
      if (m.type === "welcome") resolve();
      if (m.type !== "response" || !m.id) return;
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.error) p.reject(new Error(JSON.stringify(m.error)));
      else p.resolve(m.payload);
    });
    ws.on("error", reject);
  });
  return {
    call: (method, payload = {}) =>
      new Promise((resolve, reject) => {
        const id = String(next++);
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ type: "request", id, method, payload }));
      }),
    close: () => ws.close(),
  };
}

export async function attach(c: Control, s: Session): Promise<void> {
  await c.call("session.attach", { session_id: s.sessionId });
}

const block = (c: Control, s: Session, method: string, args: unknown): Promise<any> =>
  c.call(`com.superlogical.terminal.${method}`, { session_id: s.sessionId, block_id: s.blockId, args });

export async function resizeBlock(c: Control, s: Session, cols: number, rows: number): Promise<void> {
  await c.call("session.own_block", { session_id: s.sessionId, block_ids: [s.blockId], mode: "take" });
  await block(c, s, "resize", { columns: cols, rows });
}

// The whole format reply, paged as the mirror pages it.
export async function formatAll(c: Control, s: Session, args: Record<string, unknown>): Promise<string> {
  const first = (await block(c, s, "format", { ...args, max_bytes: 983040 })) as { content: string; id?: string };
  let content = first.content;
  let id = first.id;
  while (id !== undefined) {
    const part = (await block(c, s, "blob_read", { id, offset: Buffer.byteLength(content), max_bytes: 983040 })) as {
      data: string;
      eof: boolean;
    };
    content += part.data;
    id = part.eof ? undefined : id;
  }
  return content;
}

export const formatText = (c: Control, s: Session): Promise<string> => formatAll(c, s, { format: "text" });

export type StreamItem = { kind: "bytes"; data: Buffer } | { kind: "message"; message: Rex1Message };
export type Stream = {
  // Raw bytes before the first nonce-marked resize, and that resize.
  snapshot: Promise<{ bytes: Buffer; resize: Rex1Message; welcomeToEndMs: number }>;
  // Called with each item after the snapshot, split as server/src/lib/rex1.ts splits it.
  onItem: (handler: (item: StreamItem) => void) => void;
  lastByteAt: () => number;
  received: () => number;
  close: () => void;
};

const b64url = (s: string): Buffer => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

export async function openStream(c: Control, s: Session): Promise<Stream> {
  const { ticket } = (await c.call("data.connect", {
    session_id: s.sessionId,
    block_id: s.blockId,
    data_ref_id: "terminal",
    subprotocol: "rex.data.terminal.v1",
  })) as { ticket: string };
  const ws = new WebSocket(`ws+unix://${socketPath()}:/api/data`, "rex.data.terminal.v1");
  ws.binaryType = "nodebuffer";
  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  ws.send(Buffer.concat([Buffer.from([1]), b64url(ticket)]));
  const welcome = await new Promise<Buffer>((resolve) => ws.once("message", (m: Buffer) => resolve(m)));
  if (welcome[0] !== 0x81) throw new Error(`stream refused: 0x${welcome[1]?.toString(16)}`);
  const nonce = welcome.readBigUInt64LE(24);
  const welcomedAt = performance.now();
  const marker = Buffer.from(`\x1b_rex1;${nonce};`, "latin1");
  const splitter = new Rex1Splitter(nonce);
  const pre: Buffer[] = [];
  let preLength = 0;
  let tail = Buffer.alloc(0);
  let markerFound = false;
  let snapshotBytes: Buffer | null = null;
  let resolved = false;
  let handler: ((item: StreamItem) => void) | null = null;
  const queued: StreamItem[] = [];
  let lastByteAt = performance.now();
  let received = 0;
  let resolveSnapshot!: (v: { bytes: Buffer; resize: Rex1Message; welcomeToEndMs: number }) => void;
  const snapshot = new Promise<{ bytes: Buffer; resize: Rex1Message; welcomeToEndMs: number }>((r) => {
    resolveSnapshot = r;
  });
  const deliver = (items: StreamItem[]): void => {
    for (const item of items) {
      if (!resolved) {
        // The first item after the marker is the resize that ends the snapshot.
        if (item.kind !== "message" || item.message.type !== "resize") throw new Error("the snapshot did not end in a resize");
        resolved = true;
        resolveSnapshot({ bytes: snapshotBytes!, resize: item.message, welcomeToEndMs: performance.now() - welcomedAt });
        continue;
      }
      if (handler) handler(item);
      else queued.push(item);
    }
  };
  ws.on("message", (chunk: Buffer) => {
    lastByteAt = performance.now();
    received += chunk.length;
    if (markerFound) {
      deliver(splitter.push(chunk));
      return;
    }
    const probe = tail.length ? Buffer.concat([tail, chunk]) : chunk;
    const at = probe.indexOf(marker);
    if (at < 0) {
      pre.push(chunk);
      preLength += chunk.length;
      tail = Buffer.from(probe.subarray(Math.max(0, probe.length - marker.length + 1)));
      return;
    }
    // The marker starts `at` bytes into the probe, which begins tail.length bytes before this chunk.
    const markerAt = preLength - tail.length + at;
    pre.push(chunk);
    preLength += chunk.length;
    const all = Buffer.concat(pre, preLength);
    snapshotBytes = Buffer.from(all.subarray(0, markerAt));
    markerFound = true;
    deliver(splitter.push(all.subarray(markerAt)));
  });
  return {
    snapshot,
    onItem: (h) => {
      handler = h;
      for (const item of queued.splice(0)) h(item);
    },
    lastByteAt: () => lastByteAt,
    received: () => received,
    close: () => ws.close(1000),
  };
}

// Waits until no stream byte has arrived for quietMs, at most maxMs.
export async function quiet(stream: Stream, quietMs = 500, maxMs = 170_000): Promise<boolean> {
  const start = performance.now();
  while (performance.now() - start < maxMs) {
    if (performance.now() - stream.lastByteAt() >= quietMs) return true;
    await sleep(50);
  }
  return false;
}

// Rows of a text format, every row: the plain text has no trailing empty rows, so they are added back.
export function rowsOf(text: string): string[] {
  return text.split("\n").map((line) => line.replace(/\s+$/u, ""));
}

// Compares two whole-terminal texts (history and screen) row by row; returns the differing rows.
export function diffRows(want: string, got: string): { rows: number; differing: number; first: string[] } {
  const a = rowsOf(want);
  const b = rowsOf(got);
  while (a.length && a[a.length - 1] === "") a.pop();
  while (b.length && b[b.length - 1] === "") b.pop();
  const n = Math.max(a.length, b.length);
  const first: string[] = [];
  let differing = 0;
  for (let i = 0; i < n; i++) {
    if (a[i] === b[i]) continue;
    differing++;
    if (first.length < 3) first.push(`row ${i}: rex ${JSON.stringify(a[i]?.slice(0, 60))} ghostty ${JSON.stringify(b[i]?.slice(0, 60))}`);
  }
  return { rows: n, differing, first };
}
