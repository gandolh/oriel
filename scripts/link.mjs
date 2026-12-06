import { execFileSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { request } from "node:http";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { secretFilePath } from "./secret-file.mjs";

const STABLE_PORT = 7690;
const DEV_PORT = 5190;
const TEST_PORT = 7691;

const { values } = parseArgs({
  options: {
    port: { type: "string" },
    dev: { type: "boolean", default: false },
    test: { type: "boolean", default: false },
  },
});

function fail(message) {
  console.error(message);
  process.exit(1);
}

function readSecret() {
  if (values.test) {
    try {
      return execFileSync("docker", ["compose", "exec", "-T", "oriel", "cat", "/state/secret"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }).trim();
    } catch {
      fail("Cannot read the test container's secret. Is it running? Start it with: npm run test:up");
    }
  }
  const path = secretFilePath(process.env, { dev: values.dev });
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    fail(`No secret at ${path}. Start Oriel once so it makes one, then run this again.`);
  }
}

const ADDRESSES = ["127.0.0.1", "::1"];
const LINK_LIFETIME_SECONDS = 300;
const ABSENT = new Set(["ECONNREFUSED", "EADDRNOTAVAIL", "ENETUNREACH", "EAFNOSUPPORT", "EHOSTUNREACH"]);

function mac(secret, label, value) {
  return createHmac("sha256", secret).update(`${label}${value}`).digest("base64url");
}

function makeCode(secret) {
  const expiry = Math.floor(Date.now() / 1000) + LINK_LIFETIME_SECONDS;
  const payload = Buffer.from(`${expiry}:${randomBytes(16).toString("base64url")}`).toString("base64url");
  return `${payload}.${mac(secret, "oriel-link:", payload)}`;
}

function proofsFor(challenge, port, address, secret) {
  const named = [address, ...(values.test ? ["*"] : [])];
  return named.map((where) => mac(secret, "oriel-identity:", `${challenge}:${Number(port)}:${where}`));
}

function probe(address, port, secret) {
  const challenge = randomBytes(16).toString("base64url");
  const expected = proofsFor(challenge, port, address, secret);
  const where = address.includes(":") ? `[${address}]:${port}` : `${address}:${port}`;
  return new Promise((resolve) => {
    const req = request(
      {
        host: address,
        port: Number(port),
        path: "/api/health",
        headers: { host: `localhost:${port}`, "x-oriel-challenge": challenge },
        timeout: 3000,
      },
      (res) => {
        res.resume();
        const proof = res.headers["x-oriel-proof"];
        if (typeof proof === "string" && expected.includes(proof)) resolve({ where, state: "oriel" });
        else resolve({ where, state: "other", detail: `answered HTTP ${res.statusCode} without Oriel's proof` });
      },
    );
    req.on("timeout", () => {
      req.destroy();
      resolve({ where, state: "other", detail: "accepted the connection and did not answer" });
    });
    req.on("error", (err) => {
      if (ABSENT.has(err.code)) resolve({ where, state: "absent" });
      else
        resolve({ where, state: "other", detail: `accepted the connection and failed (${err.code ?? err.message})` });
    });
    req.end();
  });
}

const port = values.port ?? String(values.test ? TEST_PORT : values.dev ? DEV_PORT : STABLE_PORT);
if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) fail(`${port} is not a port number.`);

const secret = readSecret();
if (!secret) fail("The secret file is empty. Delete it and restart Oriel to make a new one.");

const results = await Promise.all(ADDRESSES.map((address) => probe(address, port, secret)));
const others = results.filter((result) => result.state === "other");
if (others.length > 0) {
  const lines = others.map((result) => `${result.where} ${result.detail}`);
  fail(
    `No link printed: something other than the Oriel that holds this secret answers on port ${port}. ` +
      `${lines.join("; ")}. Check the port, and that --port matches --dev or --test.`,
  );
}
if (!results.some((result) => result.state === "oriel")) {
  fail(`Oriel isn't running on port ${port}. Start it, then run this again.`);
}
console.log(`http://oriel.localhost:${port}/#code=${makeCode(secret)}`);
