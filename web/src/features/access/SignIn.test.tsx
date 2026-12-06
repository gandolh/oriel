import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SignIn } from "./SignIn";

describe("SignIn", () => {
  it("shows the name and says to open the link npm run link prints", () => {
    const markup = renderToStaticMarkup(<SignIn />);
    expect(markup).toContain("Oriel");
    expect(markup).toContain('<code translate="no">npm run link</code>');
    expect(markup).not.toContain("<button");
    expect(markup).not.toContain("<input");
  });
});
