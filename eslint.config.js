import { houseStyle } from "./vendor/house-style/eslint.config.js";

export default [
  ...houseStyle({
    root: import.meta.dirname,
    web: "web/src",
    tailwind: { css: "web/src/styles/index.css", order: true },
    server: "server/src",
    console: ["server/src/server.ts"],
    ignores: ["design/**", "corpus/**"],
    typed: { allowDefaultProject: ["scripts/*.test.ts"] },
  }),
  {
    name: "oriel/ui-sdk-only-in-wrappers",
    files: ["web/src/**/*.{ts,tsx}"],
    ignores: ["web/src/components/ui/**", "web/src/agent/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [{ group: ["@ui-sdk/*"], message: "Import ui-sdk only in a wrapper under web/src/components/ui." }],
        },
      ],
    },
  },
];
