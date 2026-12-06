// theme 1.0.0, built from the libraries repository (packages/theme/).
// MIT licensed; see LICENSE beside this file. Do not edit a vendored copy: vendor a newer build over it.
import { Plugin } from 'vite';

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

/** A Vite plugin that puts `themeBootScript(options)` in the built page's `<head>`, in place of a hand-copied script. */
declare function themeBoot(options: ThemeOptions): Plugin;

export { themeBoot };
