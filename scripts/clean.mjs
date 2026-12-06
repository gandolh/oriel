import { rmSync } from "node:fs";
import { join } from "node:path";
import { BUILD_DIRS, checkout } from "./build-dirs.mjs";

for (const folder of BUILD_DIRS) rmSync(join(checkout, folder), { recursive: true, force: true });
console.log(`Removed ${BUILD_DIRS.join(", ")} and the build info inside them.`);
