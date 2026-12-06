// theme 1.0.0, built from the libraries repository (packages/theme/).
// MIT licensed; see LICENSE beside this file. Do not edit a vendored copy: vendor a newer build over it.
const LEGACY_THEME_KEY = "theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";
const THEME_COLOR_META = 'meta[name="theme-color"]';
const APP = /^[a-z0-9][a-z0-9-]*$/;
const COLOUR = /^#[0-9a-f]{6}$/i;
function settingsFrom(options) {
    const { app, themeColor, carryOverBareKey = false } = options;
    if (!APP.test(app)) {
        throw new Error(`theme: app "${app}" must be lowercase letters, digits and dashes, and start with a letter or digit`);
    }
    if (themeColor !== undefined && !(COLOUR.test(themeColor.light) && COLOUR.test(themeColor.dark))) {
        throw new Error(`theme: themeColor needs two #rrggbb colours, got ${JSON.stringify(themeColor)}`);
    }
    return { key: `${app}.theme`, themeColor: themeColor ?? null, carryOverBareKey };
}

const VALID = (name) => `${name} === "light" || ${name} === "dark" || ${name} === "system"`;
/**
 * The inline script that sets `<html data-theme>` (and the theme-color meta, when asked) before the first paint.
 * Plain ES5, so it runs in any browser; it agrees with `createThemeStore` called with the same options.
 */
function themeBootScript(options) {
    const { key, themeColor, carryOverBareKey } = settingsFrom(options);
    const ownKey = JSON.stringify(key);
    const lines = [
        "(function () {",
        '  var theme = "light";',
        "  try {",
        `    var stored = localStorage.getItem(${ownKey});`,
    ];
    if (carryOverBareKey) {
        lines.push(`    if (!(${VALID("stored")})) {`, `      var legacy = localStorage.getItem(${JSON.stringify(LEGACY_THEME_KEY)});`, `      stored = ${VALID("legacy")} ? legacy : null;`, `      if (stored) localStorage.setItem(${ownKey}, stored);`, "    }");
    }
    lines.push('    if (stored === "dark" || stored === "system") theme = stored;', "  } catch (error) {", '    theme = "light";', "  }", "  document.documentElement.dataset.theme = theme;");
    if (themeColor !== null) {
        const query = JSON.stringify(DARK_QUERY);
        lines.push(`  var meta = document.querySelector(${JSON.stringify(THEME_COLOR_META)});`, `  var dark = theme === "dark" || (theme === "system" && typeof matchMedia === "function" && matchMedia(${query}).matches);`, `  if (meta) meta.setAttribute("content", dark ? ${JSON.stringify(themeColor.dark)} : ${JSON.stringify(themeColor.light)});`);
    }
    lines.push("})();");
    return lines.join("\n");
}

/** A Vite plugin that puts `themeBootScript(options)` in the built page's `<head>`, in place of a hand-copied script. */
function themeBoot(options) {
    const children = themeBootScript(options);
    return {
        name: "libraries-theme-boot",
        transformIndexHtml() {
            return [{ tag: "script", children, injectTo: "head" }];
        },
    };
}

export { themeBoot };
