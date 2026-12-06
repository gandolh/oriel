import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const checkout = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const BUILD_DIRS = ["shared/dist", "server/dist", "web/dist"];
