import { lazy } from "react";

/** The terminal, loaded when a session first opens: xterm.js stays out of the sign-in page. */
export const TerminalView = lazy(() => import("./Terminal").then((module) => ({ default: module.TerminalView })));
export type { TerminalLink } from "./Terminal";
export { useLeaveGuard } from "./useLeaveGuard";
