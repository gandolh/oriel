import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "./config.js";

describe("loadConfig", () => {
  it("defaults to loopback on 7690 and the socket under the runtime folder", () => {
    const config = loadConfig({ XDG_RUNTIME_DIR: "/run/user/1000" });
    expect(config.host).toBe("127.0.0.1");
    expect(config.port).toBe(7690);
    expect(config.rexSocket).toBe("/run/user/1000/rex/server.sock");
    expect(config.version).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("takes the three settings from the environment", () => {
    const config = loadConfig({ ORIEL_HOST: "0.0.0.0", ORIEL_PORT: "7691", REX_SOCKET: "/rex/server.sock" });
    expect(config).toMatchObject({ host: "0.0.0.0", port: 7691, rexSocket: "/rex/server.sock" });
  });

  it("names a bad port", () => {
    expect(() => loadConfig({ ORIEL_PORT: "99999" })).toThrow(ConfigError);
    expect(() => loadConfig({ ORIEL_PORT: "abc" })).toThrow(/ORIEL_PORT/);
  });
});
