// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

async function load() {
  vi.resetModules();
  return import("./ThemeSwitch");
}

const checked = (name: string) => screen.getByRole("radio", { name }).getAttribute("aria-checked") === "true";

describe("the theme switch", () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined }));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("is a group named Theme with three choices, Light checked on a first visit", async () => {
    const { ThemeSwitch } = await load();
    render(<ThemeSwitch />);
    expect(screen.getByRole("radiogroup", { name: "Theme" })).toBeDefined();
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    expect(checked("Light")).toBe(true);
  });

  it("keeps a choice under oriel.theme and sets data-theme", async () => {
    const { ThemeSwitch } = await load();
    render(<ThemeSwitch />);
    await userEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(checked("Dark")).toBe(true);
    expect(localStorage.getItem("oriel.theme")).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
