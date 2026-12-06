import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

const DEFAULT_PORT = 7690;
const DEFAULT_HOST = "127.0.0.1";

export interface Config {
  host: string;
  port: number;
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

const envSchema = z.object({
  ORIEL_HOST: blankAsMissing(z.string().trim()),
  ORIEL_PORT: blankAsMissing(
    z.coerce.number<string>().int().min(1).max(65535, { message: "ORIEL_PORT must be a port number (1-65535)." }),
  ),
  REX_SOCKET: blankAsMissing(z.string().trim()),
  XDG_RUNTIME_DIR: blankAsMissing(z.string().trim()),
});

export function webDistPath(): string {
  return new URL("../../web/dist", import.meta.url).pathname;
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
  return {
    host: values.ORIEL_HOST ?? DEFAULT_HOST,
    port: values.ORIEL_PORT ?? DEFAULT_PORT,
    rexSocket: values.REX_SOCKET ?? join(runtimeDir, "rex", "server.sock"),
    version: readVersion(),
  };
}
