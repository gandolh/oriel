import { describe, expect, it } from "vitest";
import { xtermTheme } from "./theme";

const page = { background: "rgb(255, 255, 255)", foreground: "rgb(27, 29, 36)", cursor: "rgb(27, 29, 36)" };

describe("xtermTheme", () => {
  it("keeps the page's colours until Rex sends a theme", () => {
    expect(xtermTheme(null, page)).toEqual(page);
  });

  it("takes Rex's colours and palette, keeping the page's where Rex sends none", () => {
    const palette = Array.from({ length: 18 }, (_, index) => `#0000${index.toString(16).padStart(2, "0")}`);
    const theme = xtermTheme({ foreground: "#eeeeee", background: null, cursor: null, palette, scheme: "dark" }, page);
    expect(theme.foreground).toBe("#eeeeee");
    expect(theme.background).toBe(page.background);
    expect(theme.cursor).toBe("#eeeeee");
    expect(theme.black).toBe("#000000");
    expect(theme.brightWhite).toBe("#00000f");
    expect(theme.extendedAnsi).toEqual(["#000010", "#000011"]);
  });
});
