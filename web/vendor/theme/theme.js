// theme 1.0.0, built from the libraries repository (packages/theme/).
// MIT licensed; see LICENSE beside this file. Do not edit a vendored copy: vendor a newer build over it.
import { useSyncExternalStore } from 'react';

const LEGACY_THEME_KEY = "theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";
const THEME_COLOR_META = 'meta[name="theme-color"]';
const APP = /^[a-z0-9][a-z0-9-]*$/;
const COLOUR = /^#[0-9a-f]{6}$/i;
/** True for `light`, `dark` and `system`. */
function isTheme(value) {
    return value === "light" || value === "dark" || value === "system";
}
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

function readLegacyTheme() {
    const value = localStorage.getItem(LEGACY_THEME_KEY);
    return isTheme(value) ? value : null;
}
function saved({ key, carryOverBareKey }) {
    try {
        const value = localStorage.getItem(key);
        if (isTheme(value))
            return value;
        const legacy = carryOverBareKey ? readLegacyTheme() : null;
        if (legacy === null)
            return "light";
        localStorage.setItem(key, legacy);
        return legacy;
    }
    catch {
        return "light";
    }
}
function remember(key, theme) {
    try {
        localStorage.setItem(key, theme);
        return true;
    }
    catch {
        return false;
    }
}
function lightOnTheServer() {
    return "light";
}
/**
 * Creates the app's theme store. In a browser it reads the saved choice at once (light on a first visit, or when
 * storage throws), sets `<html data-theme>` and the theme-color meta to match, and writes storage only for a
 * carry-over. With no `window` it reads light and touches nothing.
 */
function createThemeStore(options) {
    const settings = settingsFrom(options);
    const browser = typeof window !== "undefined";
    const system = browser && typeof matchMedia === "function" ? matchMedia(DARK_QUERY) : null;
    const listeners = new Set();
    let current = browser ? saved(settings) : "light";
    function getTheme() {
        return current;
    }
    function resolved() {
        return current === "dark" || (current === "system" && system?.matches === true) ? "dark" : "light";
    }
    function apply() {
        document.documentElement.dataset.theme = current;
        const colours = settings.themeColor;
        if (colours === null)
            return;
        const meta = document.querySelector(THEME_COLOR_META);
        meta?.setAttribute("content", resolved() === "dark" ? colours.dark : colours.light);
    }
    function setTheme(theme) {
        current = theme;
        apply();
        remember(settings.key, theme);
        for (const listener of listeners)
            listener();
    }
    function subscribe(listener) {
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
        };
    }
    function subscribeResolved(listener) {
        const stop = subscribe(listener);
        system?.addEventListener("change", listener);
        return () => {
            stop();
            system?.removeEventListener("change", listener);
        };
    }
    function useTheme() {
        return useSyncExternalStore(subscribe, getTheme, lightOnTheServer);
    }
    function useResolvedTheme() {
        return useSyncExternalStore(subscribeResolved, resolved, lightOnTheServer);
    }
    if (browser) {
        apply();
        if (settings.themeColor !== null)
            system?.addEventListener("change", apply);
    }
    return { getTheme, setTheme, subscribe, useTheme, useResolvedTheme };
}

export { createThemeStore, isTheme, themeBootScript };
