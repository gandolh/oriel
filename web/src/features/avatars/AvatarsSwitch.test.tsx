// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetAfterTest } from "../../testing/helpers";
import { AvatarsSwitch, useAvatarsShown } from ".";

function Page() {
  const [shown, setShown] = useAvatarsShown();
  return (
    <>
      <AvatarsSwitch shown={shown} onShownChange={setShown} />
      {shown && <p>the strip</p>}
    </>
  );
}

describe("the avatars' switch", () => {
  beforeEach(() => localStorage.clear());
  afterEach(resetAfterTest);

  it("is on at first, and turning it off hides the strip and is kept on the device", async () => {
    const { unmount } = render(<Page />);
    const toggle = screen.getByRole("switch", { name: "Avatars" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(toggle);
    expect(screen.queryByText("the strip")).toBeNull();
    expect(localStorage.getItem("oriel.avatars")).toBe("hidden");
    unmount();
    render(<Page />);
    expect(screen.getByRole("switch", { name: "Avatars" }).getAttribute("aria-checked")).toBe("false");
  });
});
