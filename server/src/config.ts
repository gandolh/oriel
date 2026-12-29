import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { LOOPBACK_HOSTS } from "./lib/loopback.js";

const DEFAULT_PORT = 7690;
const UNUSABLE_IN_SOCKET_URL = /[\s#?:]/;

export interface Config {
  hosts: readonly [string, ...string[]];
  port: number;
  publicPort: number;
  secretFile: string;
  foldersFile: string;
  rexSocket: string;
  version: string;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

const blankAsMissing = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (typeof value === "string" && value.trim() === "" ? undefined : value), schema.optional());

const portSetting = (name: string) =>
  blankAsMissing(
    z.coerce
      .number<string>()
      .int()
      .min(1)
      .max(65535, { message: `${name} must be a port number (1-65535).` }),
  );

const envSchema = z.object({
  ORIEL_HOST: blankAsMissing(z.string().trim()),
  ORIEL_CONTAINER: blankAsMissing(z.string().trim()),
  ORIEL_PORT: portSetting("ORIEL_PORT"),
  ORIEL_PUBLIC_PORT: portSetting("ORIEL_PUBLIC_PORT"),
  ORIEL_SECRET_FILE: blankAsMissing(z.string().trim()),
  ORIEL_FOLDERS_FILE: blankAsMissing(z.string().trim()),
  XDG_CONFIG_HOME: blankAsMissing(z.string().trim()),
  REX_SOCKET: blankAsMissing(z.string().trim()),
  XDG_RUNTIME_DIR: blankAsMissing(z.string().trim()),
});

export function webDistPath(moduleUrl: string = import.meta.url): string {
  return fileURLToPath(new URL("../../web/dist", moduleUrl));
}

function readVersion(): string {
  const manifest: unknown = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  return z.object({ version: z.string() }).parse(manifest).version;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigError(
      parsed.error.issues.map((issue) => `${String(issue.path[0] ?? "")}: ${issue.message}`).join("\n"),
    );
  }
  const values = parsed.data;
  const runtimeDir = values.XDG_RUNTIME_DIR ?? `/run/user/${process.getuid?.() ?? 1000}`;
  const configDir = values.XDG_CONFIG_HOME ?? join(homedir(), ".config");
  const port = values.ORIEL_PORT ?? DEFAULT_PORT;
  const rexSocket = values.REX_SOCKET ?? join(runtimeDir, "rex", "server.sock");
  if (
    values.ORIEL_HOST !== undefined &&
    !LOOPBACK_HOSTS.includes(values.ORIEL_HOST) &&
    values.ORIEL_CONTAINER !== "1"
  ) {
    throw new ConfigError(
      "ORIEL_HOST must be 127.0.0.1 or ::1: Oriel listens on loopback only. Another address is for the test container (ORIEL_CONTAINER=1).",
    );
  }
  if (UNUSABLE_IN_SOCKET_URL.test(rexSocket)) {
    throw new ConfigError("REX_SOCKET must not contain a space, #, ? or : (Rex's socket URL cannot carry them).");
  }
  return {
    hosts: values.ORIEL_HOST === undefined ? LOOPBACK_HOSTS : [values.ORIEL_HOST],
    port,
    publicPort: values.ORIEL_PUBLIC_PORT ?? port,
    secretFile: values.ORIEL_SECRET_FILE ?? join(configDir, "oriel", "secret"),
    foldersFile: values.ORIEL_FOLDERS_FILE ?? join(configDir, "oriel", "folders"),
    rexSocket,
    version: readVersion(),
  };
}

const FIRST_INHERITED_FD = 3;
const FD_COUNT = /^[1-9][0-9]{0,2}$/;

/**
 * The listening sockets systemd passed in (fds 3 and up), read as sd_listen_fds reads them: only when LISTEN_PID
 * names this process. LISTEN_PID, LISTEN_FDS and LISTEN_FDNAMES are unset either way, so children never see them.
 */
export function takeInheritedSockets(
  env: NodeJS.ProcessEnv = process.env,
  pid: number = process.pid,
): [number, ...number[]] | undefined {
  const { LISTEN_PID: owner, LISTEN_FDS: count } = env;
  delete env["LISTEN_PID"];
  delete env["LISTEN_FDS"];
  delete env["LISTEN_FDNAMES"];
  if (owner !== String(pid) || count === undefined || !FD_COUNT.test(count)) return undefined;
  const fds: [number, ...number[]] = [FIRST_INHERITED_FD];
  for (let fd = FIRST_INHERITED_FD + 1; fd < FIRST_INHERITED_FD + Number(count); fd += 1) fds.push(fd);
  return fds;
}
