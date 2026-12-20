// @vitest-environment jsdom
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetAfterTest } from "../testing/helpers";
import { offerAgentTools } from "./bridge";
import { AgentPage, fakeOriel, freshTheme } from "./test-page";

interface KeptTool {
  name: string;
  execute: (input: unknown, context?: { signal?: AbortSignal }) => Promise<unknown>;
}

/**
 * A browser's WebMCP, reduced to what registers a tool: it keeps each one, so the test can call it as the browser's
 * agent would.
 */
function fakeModelContext(): Map<string, KeptTool> {
  const kept = new Map<string, KeptTool>();
  Object.defineProperty(document, "modelContext", {
    configurable: true,
    value: {
      registerTool: (tool: KeptTool) => {
        kept.set(tool.name, tool);
        return Promise.resolve();
      },
    },
  });
  return kept;
}

async function call(tools: Map<string, KeptTool>, name: string, input: unknown = {}): Promise<unknown> {
  const tool = tools.get(name);
  if (!tool) throw new Error(`no ${name} tool was registered`);
  let answer: unknown;
  await act(async () => {
    answer = await tool.execute(input);
  });
  return answer;
}

describe("the tools offered through WebMCP", () => {
  let requests: string[];
  let tools: Map<string, KeptTool>;
  let unregister: () => void;
  beforeEach(() => {
    freshTheme();
    requests = fakeOriel();
    tools = fakeModelContext();
    unregister = offerAgentTools();
  });
  afterEach(() => {
    unregister();
    Reflect.deleteProperty(document, "modelContext");
    resetAfterTest();
  });

  it("registers snapshot, act and query, and snapshot lists the page's controls", async () => {
    expect([...tools.keys()].sort()).toEqual(["act", "query", "snapshot"]);
    render(<AgentPage />);
    const listed = (await call(tools, "snapshot")) as { label: string }[];
    expect(listed.map((control) => control.label)).toEqual([
      "Theme",
      "Message box",
      "Avatars",
      "Open work",
      "Open play",
      "New session",
      "Make a session",
    ]);
  });

  it("opens a session when act asks for one", async () => {
    render(<AgentPage />);
    const result = await call(tools, "act", { steps: [{ ref: "Open work", action: "press", args: [] }] });
    expect(result).toMatchObject({ ok: true });
    expect(requests).toEqual(["POST /api/sessions/work/attach", "POST /api/sessions/work/seen"]);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Open work" }).getAttribute("aria-current")).toBe("true"),
    );
  });

  it("refuses a theme change through act, and the theme stays", async () => {
    render(<AgentPage />);
    const result = await call(tools, "act", { steps: [{ ref: "Theme", action: "setValue", args: ["Dark"] }] });
    expect(result).toMatchObject({ ok: false, error: { message: expect.stringMatching(/refused setValue/) } });
    expect(screen.getByRole("radio", { name: "Light" }).getAttribute("aria-checked")).toBe("true");
    expect(localStorage.getItem("oriel.theme")).toBeNull();
    expect(requests).toEqual([]);
  });
});
