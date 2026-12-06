import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { THEME_OPTIONS } from "./src/features/theme/theme-options.ts";
import { themeBoot } from "./vendor/theme/theme-vite.js";

const DEV_SERVER_PORT = 7692;
const DEV_PAGE_PORT = 5190;

export default defineConfig({
  plugins: [react(), tailwindcss(), themeBoot(THEME_OPTIONS)],
  server: {
    port: DEV_PAGE_PORT,
    strictPort: true,
    proxy: { "/api": { target: `http://127.0.0.1:${DEV_SERVER_PORT}` } },
  },
  preview: { port: DEV_PAGE_PORT, strictPort: true },
});
