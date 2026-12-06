import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HealthStatus } from "./HealthStatus";

describe("HealthStatus", () => {
  it("says the version when the server is up", () => {
    expect(renderToStaticMarkup(<HealthStatus state={{ status: "ok", version: "0.1.0" }} />)).toContain(
      "Server is up, version 0.1.0",
    );
  });

  it("says why when the server is down", () => {
    expect(
      renderToStaticMarkup(<HealthStatus state={{ status: "down", message: "The server answered 502" }} />),
    ).toContain("Server is down: The server answered 502");
  });

  it("is a status region while it checks", () => {
    const markup = renderToStaticMarkup(<HealthStatus state={{ status: "loading" }} />);
    expect(markup).toContain('role="status"');
    expect(markup).toContain("Checking the server");
  });
});
