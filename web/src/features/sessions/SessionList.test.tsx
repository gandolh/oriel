// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetAfterTest } from "../../testing/helpers";
import { SessionList } from "./SessionList";

const sessions = [
  { id: "s1", label: "work" },
  { id: "s2", label: "play" },
];

describe("SessionList", () => {
  afterEach(resetAfterTest);

  it("lists the sessions by label and marks the open one", () => {
    render(<SessionList state={{ status: "ok", sessions }} openId="s2" onOpen={() => undefined} />);
    expect(screen.getByRole("button", { name: "Open work" }).getAttribute("aria-current")).toBe("false");
    expect(screen.getByRole("button", { name: "Open play" }).getAttribute("aria-current")).toBe("true");
  });

  it("opens the session that is clicked", async () => {
    const onOpen = vi.fn();
    render(<SessionList state={{ status: "ok", sessions }} openId={null} onOpen={onOpen} />);
    await userEvent.click(screen.getByRole("button", { name: "Open work" }));
    expect(onOpen).toHaveBeenCalledWith("s1");
  });

  it("says what to do when there are none, while loading, and when Oriel fails", () => {
    const { rerender } = render(<SessionList state={{ status: "loading" }} openId={null} onOpen={() => undefined} />);
    expect(screen.getByText(/Reading Rex's sessions/)).toBeDefined();
    rerender(<SessionList state={{ status: "ok", sessions: [] }} openId={null} onOpen={() => undefined} />);
    expect(screen.getByText(/No sessions yet\. Make one below\./)).toBeDefined();
    rerender(
      <SessionList
        state={{ status: "down", message: "Rex is not connected" }}
        openId={null}
        onOpen={() => undefined}
      />,
    );
    expect(screen.getByRole("alert").textContent).toBe("Rex is not connected");
  });
});
