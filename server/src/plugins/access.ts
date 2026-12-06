import fp from "fastify-plugin";
import { ApiError } from "../lib/errors.js";
import type { Credentials } from "../lib/credentials.js";

export interface AccessOptions {
  publicPort: number;
  credentials: Credentials;
}

const PAGE_HOST = "oriel.localhost";
const LOOPBACK_NAMES = ["127.0.0.1", "localhost"];
const HEALTH_PATH = "/api/health";
const SESSION_PATH = "/api/session";

function pathOf(url: string): string {
  const raw = url.split("?")[0] ?? "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function isApiPath(path: string): boolean {
  return path.toLowerCase().startsWith("/api");
}

function readsOnly(method: string): boolean {
  return method === "GET" || method === "HEAD";
}

export const accessPlugin = fp<AccessOptions>(
  async (app, { publicPort, credentials }) => {
    const pageHost = `${PAGE_HOST}:${publicPort}`;
    const pageOrigin = `http://${pageHost}`;
    const loopbackHosts = new Set(LOOPBACK_NAMES.map((name) => `${name}:${publicPort}`));

    app.addHook("onRequest", async (request, reply) => {
      const { method, headers } = request;
      const path = pathOf(request.url);
      const isHealthProbe = readsOnly(method) && request.url.split("?")[0] === HEALTH_PATH;

      if (headers.host !== pageHost) {
        if (headers.host !== undefined && loopbackHosts.has(headers.host)) {
          if (isHealthProbe) return;
          if (readsOnly(method) && request.url.startsWith("/") && !isApiPath(path)) {
            return reply.redirect(`${pageOrigin}${request.url}`, 308);
          }
        }
        throw new ApiError("misdirected", `Open Oriel at ${pageOrigin}/`);
      }

      const upgrading = headers.upgrade?.toLowerCase() === "websocket";
      if ((!readsOnly(method) || upgrading) && headers.origin !== pageOrigin) {
        throw new ApiError("forbidden", "The Origin header is not Oriel's page");
      }

      if (!isApiPath(path)) return;
      const open =
        (path === SESSION_PATH && (readsOnly(method) || method === "POST")) ||
        (path === HEALTH_PATH && readsOnly(method));
      if (open || credentials.cookieMatches(headers.cookie)) return;
      throw new ApiError("unauthorized", "Sign in with the link that npm run link prints");
    });
  },
  { name: "access" },
);
