import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [tailwindcss()],
  test: {
    include: ["*/src/**/*.test.{ts,tsx}", "scripts/*.test.ts"],
    exclude: ["**/*.rex.test.ts", "**/node_modules/**"],
    pool: "forks",
    css: { include: [/\.css\?inline$/] },
  },
});
