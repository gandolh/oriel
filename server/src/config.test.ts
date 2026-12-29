import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig, takeInheritedSockets, webDistPath } from "./config.js";

describe("loadConfig", () => {
  it("defaults to loopback on 7690 and the socket under the runtime folder", () => {
    const config = loadConfig({ XDG_RUNTIME_DIR: "/run/user/1000" });
    expect(config.hosts).toEqual(["127.0.0.1", "::1"]);
    expect(config.port).toBe(7690);
    expect(config.rexSocket).toBe("/run/user/1000/rex/server.sock");
    expect(config.version).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("takes the three settings from the environment", () => {
    const config = loadConfig({ ORIEL_HOST: "::1", ORIEL_PORT: "7691", REX_SOCKET: "/rex/server.sock" });
    expect(config).toMatchObject({ hosts: ["::1"], port: 7691, rexSocket: "/rex/server.sock" });
    expect(loadConfig({ ORIEL_HOST: "127.0.0.1" }).hosts).toEqual(["127.0.0.1"]);
  });

  it.each(["0.0.0.0", "::", "192.168.1.20", "localhost", "127.0.0.2"])(
    "refuses ORIEL_HOST=%s outside the test container",
    (ORIEL_HOST) => {
      expect(() => loadConfig({ ORIEL_HOST })).toThrow(/ORIEL_HOST/);
      expect(() => loadConfig({ ORIEL_HOST, ORIEL_CONTAINER: "0" })).toThrow(/ORIEL_HOST/);
    },
  );

  it("takes any ORIEL_HOST inside the test container", () => {
    const config = loadConfig({ ORIEL_HOST: "0.0.0.0", ORIEL_CONTAINER: "1" });
    expect(config.hosts).toEqual(["0.0.0.0"]);
  });

  it.each(["/run/my rex/server.sock", "/run/rex#1/server.sock", "/run/rex?/s.sock", "/run/a:b/s.sock"])(
    "refuses a Rex socket path that cannot ride in the socket URL: %s",
    (REX_SOCKET) => {
      expect(() => loadConfig({ REX_SOCKET })).toThrow(/REX_SOCKET/);
    },
  );

  it("names a bad port", () => {
    expect(() => loadConfig({ ORIEL_PORT: "99999" })).toThrow(ConfigError);
    expect(() => loadConfig({ ORIEL_PORT: "abc" })).toThrow(/ORIEL_PORT/);
  });
});

describe("loadConfig, access settings", () => {
  it("keeps the secret under the config folder and shows the browser the listening port", () => {
    const config = loadConfig({ XDG_CONFIG_HOME: "/cfg", ORIEL_PORT: "7691" });
    expect(config.secretFile).toBe("/cfg/oriel/secret");
    expect(config.publicPort).toBe(7691);
  });

  it("takes the secret file and the public port from the environment", () => {
    const config = loadConfig({ ORIEL_SECRET_FILE: "/state/secret", ORIEL_PUBLIC_PORT: "5190", ORIEL_PORT: "7692" });
    expect(config).toMatchObject({ secretFile: "/state/secret", publicPort: 5190, port: 7692 });
  });

  it("keeps the list of folders beside the secret, unless ORIEL_FOLDERS_FILE names another file", () => {
    expect(loadConfig({ XDG_CONFIG_HOME: "/cfg" }).foldersFile).toBe("/cfg/oriel/folders");
    expect(loadConfig({ XDG_CONFIG_HOME: "/cfg", ORIEL_FOLDERS_FILE: " /lists/mine " }).foldersFile).toBe(
      "/lists/mine",
    );
    expect(loadConfig({ XDG_CONFIG_HOME: "/cfg", ORIEL_FOLDERS_FILE: "" }).foldersFile).toBe("/cfg/oriel/folders");
  });

  it("names a bad public port", () => {
    expect(() => loadConfig({ ORIEL_PUBLIC_PORT: "0" })).toThrow(/ORIEL_PUBLIC_PORT/);
  });
});

describe("webDistPath", () => {
  it("returns a file path, not a percent-encoded one, for a checkout with a space in its path", () => {
    expect(webDistPath("file:///opt/my%20checkout/server/src/config.ts")).toBe("/opt/my checkout/web/dist");
  });
});

describe("takeInheritedSockets", () => {
  const passed = () => ({ LISTEN_PID: "4242", LISTEN_FDS: "2", LISTEN_FDNAMES: "v4:v6", PATH: "/bin" });

  it("takes fds 3 and up when LISTEN_PID names this process, and unsets the three variables", () => {
    const env: NodeJS.ProcessEnv = passed();
    expect(takeInheritedSockets(env, 4242)).toEqual([3, 4]);
    expect(env).toEqual({ PATH: "/bin" });
  });

  it("takes nothing when LISTEN_PID names another process, and still unsets the variables", () => {
    const env: NodeJS.ProcessEnv = passed();
    expect(takeInheritedSockets(env, 4243)).toBeUndefined();
    expect(env).toEqual({ PATH: "/bin" });
  });

  it("takes nothing when LISTEN_FDS is missing, zero or not a count", () => {
    for (const count of [undefined, "0", "two", "-1"]) {
      const env: NodeJS.ProcessEnv = { ...passed(), LISTEN_FDS: count };
      expect(takeInheritedSockets(env, 4242)).toBeUndefined();
    }
  });
});
