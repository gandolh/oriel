import { createAgent, registerTools } from "@ui-sdk/react/agent";
import { allowedByPolicy } from "./policy";

type PageAgent = ReturnType<typeof createAgent>;

/** The page's agent bridge: it reads every ui-sdk control and runs only the steps the policy allows. */
export function createPageAgent(): PageAgent {
  return createAgent({ allow: (step) => allowedByPolicy(step) });
}

/**
 * Offers the bridge's tools to the browser's own agent through WebMCP, where the browser has it. The bridge's
 * `allow` is the policy; this one only refuses a step on a `data-agent-confirm` control, and the page has none.
 */
export function offerAgentTools(agent: PageAgent = createPageAgent()): () => void {
  return registerTools(agent, { allow: (step) => !step.confirm });
}
