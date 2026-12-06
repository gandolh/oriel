import http from "node:http";
import WebSocket from "ws";

const sock = process.env.REX_SOCKET ?? "/rex/server.sock";

const llms = await new Promise((resolve, reject) => {
  http
    .get({ socketPath: sock, path: "/llms.txt" }, (res) => {
      let n = 0;
      res.on("data", (d) => (n += d.length));
      res.on("end", () => resolve({ status: res.statusCode, bytes: n }));
    })
    .on("error", reject);
});
console.log("llms.txt", llms.status, llms.bytes, "bytes");

const ws = new WebSocket(`ws+unix://${sock}:/api/control`, "rex.control.v1");
ws.on("open", () => {
  ws.send(
    JSON.stringify({
      type: "hello",
      api_revision: 31,
      client: { kind: "app", platform: "web", name: "oriel-spike", version: "0.0.0", label: "oriel-spike" },
    }),
  );
});
ws.on("message", (raw) => {
  const msg = JSON.parse(raw.toString());
  if (msg.type === "welcome") {
    console.log("welcome api_revision", msg.api_revision, "client", msg.client?.id, "resumed", msg.client?.resumed);
    ws.send(JSON.stringify({ type: "request", id: "1", method: "server.status" }));
  } else if (msg.type === "response" && msg.id === "1") {
    const p = msg.payload ?? {};
    console.log("server.status", JSON.stringify({ version: p.version, api: p.api_revision, you: p.you ?? p.principal }));
    ws.close();
  }
});
ws.on("unexpected-response", (_req, res) => {
  console.error("control refused: HTTP", res.statusCode);
  process.exit(1);
});
ws.on("error", (e) => {
  console.error("control error:", e.message);
  process.exit(1);
});
