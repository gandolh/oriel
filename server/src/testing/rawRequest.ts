import { connect } from "node:net";

export interface RawResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

const TIMEOUT_MS = 2_000;
const HEAD_END = "\r\n\r\n";

function parse(text: string): { response: RawResponse; complete: boolean } | null {
  const end = text.indexOf(HEAD_END);
  if (end < 0) return null;
  const [statusLine = "", ...lines] = text.slice(0, end).split("\r\n");
  const headers: Record<string, string> = {};
  for (const line of lines) {
    const colon = line.indexOf(":");
    if (colon > 0) headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
  }
  const body = text.slice(end + HEAD_END.length);
  const length = Number(headers["content-length"] ?? "0");
  return {
    response: { status: Number(statusLine.split(" ")[1]), headers, body },
    complete: Buffer.byteLength(body) >= length,
  };
}

export function rawRequest(
  port: number,
  requestLine: string,
  headers: Record<string, string>,
  body = "",
): Promise<RawResponse> {
  const lines = [requestLine, ...Object.entries(headers).map(([name, value]) => `${name}: ${value}`)];
  if (body !== "") lines.push(`content-length: ${Buffer.byteLength(body)}`);
  const bytes = `${lines.join("\r\n")}${HEAD_END}${body}`;
  return new Promise((resolve, reject) => {
    const socket = connect({ host: "127.0.0.1", port });
    let text = "";
    const finish = (error?: Error) => {
      clearTimeout(timer);
      socket.destroy();
      const parsed = parse(text);
      if (parsed) resolve(parsed.response);
      else reject(error ?? new Error(`no HTTP response to ${requestLine}`));
    };
    const timer = setTimeout(() => finish(new Error(`no answer in time to ${requestLine}`)), TIMEOUT_MS);
    socket.setEncoding("utf8");
    socket.on("connect", () => socket.write(bytes));
    socket.on("data", (chunk: string) => {
      text += chunk;
      if (parse(text)?.complete) finish();
    });
    socket.on("end", () => finish());
    socket.on("error", (error) => finish(error));
  });
}
