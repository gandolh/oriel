import type { AgentAction } from "@ui-sdk/react/agent";

/** The attribute a session's entry in the list carries, so the policy knows it from any other "Open …" button. */
const SESSION_ENTRY = "data-session-entry";

interface Allowed {
  component: string;
  action: string;
  /** Whether the step's label names this control. */
  names: (label: string) => boolean;
  /** What the step does, for the trial page and a reader of this file. */
  does: string;
}

function isSessionEntry(label: string): boolean {
  return Array.from(document.querySelectorAll(`[${SESSION_ENTRY}]`)).some(
    (entry) => entry.getAttribute("aria-label") === label,
  );
}

/**
 * What an agent may do on the page. Every step is refused unless a line here lists its component, action and label,
 * so a control a later brief adds stays refused until that brief lists it. An agent may open sessions and make one;
 * it never closes, renames or removes anything, never changes a setting (the theme, the message box's switch, the
 * avatars' switch), and never types into a terminal (the message box is `data-agent-hidden`). The avatars aren't
 * ui-sdk controls, so an agent doesn't see them; the session list opens the same sessions.
 */
const AGENT_POLICY: readonly Allowed[] = [
  {
    component: "button",
    action: "press",
    names: isSessionEntry,
    does: "opens that session in the page",
  },
  {
    component: "input",
    action: "setValue",
    names: (label) => label === "New session",
    does: "fills the label of the session to make",
  },
  {
    component: "button",
    action: "press",
    names: (label) => label === "Make a session",
    does: "makes a new session with that label, touching no other",
  },
];

/** The bridge's `allow`: true only for a step a line of the policy lists. */
export function allowedByPolicy(step: AgentAction): boolean {
  const label = step.label;
  if (label === undefined) return false;
  return AGENT_POLICY.some(
    (allowed) => allowed.component === step.component && allowed.action === step.action && allowed.names(label),
  );
}
