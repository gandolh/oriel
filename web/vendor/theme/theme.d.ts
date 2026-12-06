// theme 1.0.0, built from the libraries repository (packages/theme/).
// MIT licensed; see LICENSE beside this file. Do not edit a vendored copy: vendor a newer build over it.
/** The theme the user picked. `system` follows the operating system, live. */
type Theme = "light" | "dark" | "system";
/** The theme in force: System resolved by `prefers-color-scheme`. */
type ResolvedTheme = "light" | "dark";
/** What an app tells the theme store and the boot script about itself. */
interface ThemeOptions {
    /** The app's name: lowercase letters, digits and dashes. The choice is kept under `<app>.theme`. */
    app: string;
    /** Two `#rrggbb` colours for the first `<meta name="theme-color">`, which then follows the theme in force. */
    themeColor?: {
        light: string;
        dark: string;
    };
    /** Copies a valid bare `theme` value into `<app>.theme` once, when the app's own key holds none. Off by default. */
    carryOverBareKey?: boolean;
}
/** True for `light`, `dark` and `system`. */
declare function isTheme(value: unknown): value is Theme;

/**
 * The inline script that sets `<html data-theme>` (and the theme-color meta, when asked) before the first paint.
 * Plain ES5, so it runs in any browser; it agrees with `createThemeStore` called with the same options.
 */
declare function themeBootScript(options: ThemeOptions): string;

/** One app's theme. The methods are closures, so they may be destructured. */
interface ThemeStore {
    /** The theme the user picked. */
    getTheme(): Theme;
    /** Applies a theme to `<html data-theme>`, keeps it under `<app>.theme`, and tells every subscriber. */
    setTheme(theme: Theme): void;
    /** Calls the listener after every `setTheme`; returns the function that stops it. */
    subscribe(listener: () => void): () => void;
    /** The theme the user picked, re-rendering when it changes. */
    useTheme(): Theme;
    /** The theme in force, re-rendering on a pick and, under System, on a `prefers-color-scheme` change. */
    useResolvedTheme(): ResolvedTheme;
}
/**
 * Creates the app's theme store. In a browser it reads the saved choice at once (light on a first visit, or when
 * storage throws), sets `<html data-theme>` and the theme-color meta to match, and writes storage only for a
 * carry-over. With no `window` it reads light and touches nothing.
 */
declare function createThemeStore(options: ThemeOptions): ThemeStore;

export { createThemeStore, isTheme, themeBootScript };
export type { ResolvedTheme, Theme, ThemeOptions, ThemeStore };
