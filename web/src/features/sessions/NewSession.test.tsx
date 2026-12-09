// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAfterTest } from "../../testing/helpers";
import { NewSession } from "./NewSession";

let bodies: { label?: string; idempotencyKey: string }[];
let answers: Response[];

describe("NewSession", () => {
  beforeEach(() => {
    bodies = [];
    answers = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_path: string, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)) as { label?: string; idempotencyKey: string });
        return answers.shift() ?? Response.json({ id: "s9", blockId: "b9" });
      }),
    );
  });

  afterEach(resetAfterTest);

  it("makes a session with the label typed and hands it on", async () => {
    const onCreated = vi.fn();
    render(<NewSession onCreated={onCreated} />);
    await userEvent.type(screen.getByRole("textbox", { name: "New session" }), "build");
    await userEvent.click(screen.getByRole("button", { name: "Make a session" }));
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: "s9", blockId: "b9" }));
    expect(bodies[0]?.label).toBe("build");
    expect(bodies[0]?.idempotencyKey).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "New session" }).value).toBe("");
  });

  it("sends no label when none is typed", async () => {
    render(<NewSession onCreated={() => undefined} />);
    await userEvent.click(screen.getByRole("button", { name: "Make a session" }));
    await vi.waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0] && "label" in bodies[0]).toBe(false);
  });

  it("tries again with the same key after a failure, and a new one after a success", async () => {
    answers.push(Response.json({ code: "unavailable", message: "Rex is not connected" }, { status: 503 }));
    const onCreated = vi.fn();
    render(<NewSession onCreated={onCreated} />);
    const button = screen.getByRole("button", { name: "Make a session" });
    await userEvent.click(button);
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Rex is not connected");
    await userEvent.click(button);
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    await userEvent.click(button);
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(2));
    const keys = bodies.map((body) => body.idempotencyKey);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[1]);
  });
});
