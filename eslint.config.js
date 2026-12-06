import { houseStyle } from "./vendor/house-style/eslint.config.js";

export default [
  ...houseStyle({
    root: import.meta.dirname,
    web: "web/src",
    tailwind: { css: "web/src/styles/index.css", order: true },
    server: "server/src",
    console: ["server/src/server.ts"],
    ignores: ["src/**", "tools/**", "docs/**", "tests/**", "assets/**", "design/**", "corpus/**"],
  }),
];
