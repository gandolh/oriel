// @vitest-environment jsdom
import type { SessionStatus } from "@oriel/shared";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { advance, resetAfterTest, setVisibility } from "../../testing/helpers";
import { AvatarLayer, DRAG_THRESHOLD, HOVER_MS } from "./AvatarLayer";
import { status } from "./testing";

// jsdom has no canvas: the sheets stay unpainted, and everything else runs as in the page.
vi.mock("./sheets", async (original) => ({
  ...(await original<typeof import("./sheets")>()),
  characterSheet: () => "",
  marksSheet: () => "",
}));

const FLOOR = 500;

/** The strip, 600 px wide from x = 100, its floor at y = 500. */
function ground(): HTMLDivElement {
  const strip = document.createElement("div");
  strip.getBoundingClientRect = () => DOMRect.fromRect({ x: 100, y: FLOOR - 48, width: 600, height: 48 });
  document.body.append(strip);
  return strip;
}

function avatarOf(id: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-avatar="${id}"]`);
  if (!found) throw new Error(`no avatar for ${id}`);
  return found;
}

function show(sessions: SessionStatus[], onOpen: (id: string) => void = () => undefined) {
  const strip = ground();
  const view = render(<AvatarLayer sessions={sessions} ground={strip} onOpen={onOpen} />);
  return {
    ...view,
    again: (next: SessionStatus[]) => view.rerender(<AvatarLayer sessions={next} ground={strip} onOpen={onOpen} />),
  };
}

describe("the avatar layer", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"],
    });
  });
  afterEach(resetAfterTest);

  it("draws one avatar per session on the floor, in a layer hidden from assistive technology", async () => {
    const { container } = show([status("work"), status("play")]);
    await advance(100);
    const layer = container.firstElementChild as HTMLElement;
    expect(layer.getAttribute("aria-hidden")).toBe("true");
    expect(layer.className).toContain("pointer-events-none");
    for (const id of ["work", "play"]) {
      const avatar = avatarOf(id);
      expect(avatar.className).toContain("pointer-events-auto");
      expect(avatar.tabIndex).toBe(-1);
      const [, top] = /translate3d\(-?\d+px, (-?\d+)px/.exec(avatar.style.transform) ?? [];
      expect(Number(top) + 44).toBeLessThanOrEqual(FLOOR);
    }
  });

  it("opens the session on a press that moves less than 4 px", async () => {
    const onOpen = vi.fn();
    show([status("work")], onOpen);
    await advance(50);
    const avatar = avatarOf("work");
    fireEvent.pointerDown(avatar, { pointerId: 1, button: 0, clientX: 300, clientY: 470 });
    fireEvent.pointerMove(avatar, { pointerId: 1, clientX: 300 + DRAG_THRESHOLD - 1, clientY: 470 });
    fireEvent.pointerUp(avatar, { pointerId: 1, clientX: 300 + DRAG_THRESHOLD - 1, clientY: 470 });
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("work");
  });

  it("drags on a longer move, holds the avatar under the pointer, and drops it back on the floor", async () => {
    const onOpen = vi.fn();
    show([status("work")], onOpen);
    await advance(50);
    const avatar = avatarOf("work");
    fireEvent.pointerDown(avatar, { pointerId: 1, button: 0, clientX: 300, clientY: 470 });
    fireEvent.pointerMove(avatar, { pointerId: 1, clientX: 300 + DRAG_THRESHOLD, clientY: 470 });
    fireEvent.pointerMove(avatar, { pointerId: 1, clientX: 400, clientY: 200 });
    await advance(50);
    expect(avatar.dataset.held).toBe("");
    expect(avatar.dataset.frame).toMatch(/^held/);
    expect(avatar.style.transform).toBe("translate3d(376px, 192px, 0px)");
    fireEvent.pointerUp(avatar, { pointerId: 1, clientX: 400, clientY: 200 });
    expect(onOpen).not.toHaveBeenCalled();
    expect(avatar.dataset.held).toBeUndefined();
    await advance(1500);
    expect(avatar.style.transform).toMatch(new RegExp(`, ${FLOOR - 44}px, 0px\\)$`));
  });

  it("shows which session it is after a 300 ms hover", async () => {
    show([status("work", { label: "build", focusedTitle: "npm test", state: "working", msg: "Running tests" })]);
    await advance(50);
    fireEvent.pointerEnter(avatarOf("work"));
    await advance(HOVER_MS - 50);
    expect(screen.queryByRole("tooltip", { hidden: true })).toBeNull();
    await advance(100);
    const tooltip = screen.getByRole("tooltip", { hidden: true });
    expect(tooltip.textContent).toBe("buildnpm testworking · Running tests");
    fireEvent.pointerLeave(avatarOf("work"));
    expect(screen.queryByRole("tooltip", { hidden: true })).toBeNull();
  });

  it("clears the check once the session is opened and the feed says it was seen", async () => {
    const { again } = show([status("work", { state: "working" })]);
    await advance(100);
    again([status("work", { state: "done", unseen: true })]);
    await advance(1000);
    expect(avatarOf("work").dataset.mark).toBe("check");
    again([status("work", { state: "done", unseen: false })]);
    await advance(100);
    expect(avatarOf("work").dataset.mark).toBe("");
  });

  it("stops its loop while the tab is hidden", async () => {
    show([status("work")]);
    await advance(100);
    const frames = vi.spyOn(window, "requestAnimationFrame");
    setVisibility("hidden");
    await advance(1000);
    expect(frames).not.toHaveBeenCalled();
    setVisibility("visible");
    await advance(100);
    expect(frames).toHaveBeenCalled();
  });
});
