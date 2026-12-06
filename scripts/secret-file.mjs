import { homedir } from "node:os";
import { join } from "node:path";

export function secretFilePath(env, { dev }) {
  const fromEnv = env.ORIEL_SECRET_FILE?.trim();
  if (fromEnv) return fromEnv;
  const configDir = env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config");
  return join(configDir, "oriel", dev ? "secret-dev" : "secret");
}
