import preset from "./vendor/house-style/knip.json" with { type: "json" };

export default {
  ...preset,
  ignore: [...preset.ignore, "corpus/**", "design/**"],
  // A system tool from systemd, not an npm binary: the socket activation test runs the server under it.
  ignoreBinaries: ["systemd-socket-activate"],
};
