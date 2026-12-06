import preset from "./vendor/house-style/knip.json" with { type: "json" };

export default {
  ...preset,
  ignore: [...preset.ignore, "src/**", "tools/**", "docs/**", "tests/**", "corpus/**"],
};
