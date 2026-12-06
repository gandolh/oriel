import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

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

function secretFilePath() {
  const fromEnv = process.env.ORIEL_SECRET_FILE?.trim();
  if (fromEnv) return fromEnv;
  const configDir = process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config");
  return join(configDir, "oriel", "secret");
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
  const path = secretFilePath();
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    fail(`No secret at ${path}. Start Oriel once so it makes one, then run this again.`);
  }
}

const port = values.port ?? String(values.test ? TEST_PORT : values.dev ? DEV_PORT : STABLE_PORT);
if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) fail(`${port} is not a port number.`);

const secret = readSecret();
if (!secret) fail("The secret file is empty. Delete it and restart Oriel to make a new one.");
console.log(`http://oriel.localhost:${port}/#token=${secret}`);
