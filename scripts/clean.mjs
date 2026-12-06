import { rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const checkout = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BUILD_DIRS = ["shared/dist", "server/dist", "web/dist"];

for (const folder of BUILD_DIRS) rmSync(join(checkout, folder), { recursive: true, force: true });
console.log(`Removed ${BUILD_DIRS.join(", ")} and the build info inside them.`);
