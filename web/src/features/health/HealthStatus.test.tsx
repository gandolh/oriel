import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HealthStatus } from "./HealthStatus";

describe("HealthStatus", () => {
  it("says the version and that Rex is ready", () => {
    const markup = renderToStaticMarkup(<HealthStatus state={{ status: "ok", version: "0.1.0", rex: "ready" }} />);
    expect(markup).toContain("Oriel is up (version 0.1.0) and Rex is ready.");
    expect(markup).toContain("bg-ok");
  });

  it("says Rex isn't answering, without a green dot, when Rex is down", () => {
    const markup = renderToStaticMarkup(<HealthStatus state={{ status: "ok", version: "0.1.0", rex: "rex-down" }} />);
    expect(markup).toContain("but Rex isn&#x27;t answering");
    expect(markup).not.toContain("bg-ok");
  });

  it("shows the message as given when the server is down", () => {
    expect(renderToStaticMarkup(<HealthStatus state={{ status: "down", message: "Reload the page." }} />)).toContain(
      "Reload the page.",
    );
  });

  it("is a status region while it checks", () => {
    const markup = renderToStaticMarkup(<HealthStatus state={{ status: "loading" }} />);
    expect(markup).toContain('role="status"');
    expect(markup).toContain("Checking the server…");
  });
});
