// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetAfterTest } from "../testing/helpers";
import { createPageAgent } from "./bridge";
import { AgentPage, fakeOriel, freshTheme } from "./test-page";

const checked = (name: string) => screen.getByRole("radio", { name }).getAttribute("aria-checked") === "true";

describe("the agent bridge", () => {
  let requests: string[];
  beforeEach(() => {
    freshTheme();
    requests = fakeOriel();
  });
  afterEach(resetAfterTest);

  it("names every control it lists, and neither lists nor fills the message box", async () => {
    render(<AgentPage />);
    const agent = createPageAgent();
    const listed = agent.snapshot();
    expect(listed.map((control) => control.label)).toEqual([
      "Theme",
      "Message box",
      "Avatars",
      "Open work",
      "Open play",
      "New session",
      "Make a session",
    ]);
    expect(screen.getByRole("textbox", { name: "Message to the terminal" })).toBeDefined();
    const fill = await agent.act({ steps: [{ ref: "Message to the terminal", action: "setValue", args: ["ls"] }] });
    expect(fill.ok).toBe(false);
    expect(fill.error?.message).toMatch(/isn't available to agents/);
  });

  it("opens a session from the list", async () => {
    render(<AgentPage />);
    const result = await createPageAgent().act({ steps: [{ ref: "Open play", action: "press", args: [] }] });
    expect(result.ok).toBe(true);
    expect(requests).toContain("POST /api/sessions/play/attach");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Open play" }).getAttribute("aria-current")).toBe("true"),
    );
  });

  it("makes a session with the label it fills in", async () => {
    render(<AgentPage />);
    const result = await createPageAgent().act({
      steps: [
        { ref: "New session", action: "setValue", args: ["agent"] },
        { ref: "Make a session", action: "press", args: [] },
      ],
    });
    expect(result.ok).toBe(true);
    expect(requests).toContain("POST /api/sessions");
    expect(await screen.findByText("Made made")).toBeDefined();
  });

  it("refuses the theme and leaves it as it was", async () => {
    render(<AgentPage />);
    const result = await createPageAgent().act({ steps: [{ ref: "Theme", action: "setValue", args: ["dark"] }] });
    expect(result.error?.message).toMatch(/refused setValue/);
    expect(checked("Light")).toBe(true);
    expect(localStorage.getItem("oriel.theme")).toBeNull();
  });

  it("refuses the message box's off switch and leaves the box shown", async () => {
    render(<AgentPage />);
    const result = await createPageAgent().act({
      steps: [{ ref: "Message box", action: "setChecked", args: [false] }],
    });
    expect(result.error?.message).toMatch(/refused setChecked/);
    expect(screen.getByRole("switch", { name: "Message box" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("textbox", { name: /Message/ })).toBeDefined();
    expect(requests).toEqual([]);
  });

  it("refuses the avatars' switch and leaves them on", async () => {
    render(<AgentPage />);
    const result = await createPageAgent().act({ steps: [{ ref: "Avatars", action: "setChecked", args: [false] }] });
    expect(result.error?.message).toMatch(/refused setChecked/);
    expect(screen.getByRole("switch", { name: "Avatars" }).getAttribute("aria-checked")).toBe("true");
    expect(localStorage.getItem("oriel.avatars")).toBeNull();
  });
});
