import { KEY_HEADER } from "@oriel/shared";
import fp from "fastify-plugin";
import { ApiError } from "../lib/errors.js";
import { headerValue, type Credentials } from "../lib/credentials.js";
import { describeAddress, LOOPBACK_HOSTS } from "../lib/loopback.js";

export interface AccessOptions {
  publicPort: number;
  credentials: Credentials;
}

const PAGE_HOST = "oriel.localhost";
const HEALTH_PATH = "/api/health";
const SESSION_PATH = "/api/session";

export function decodedPath(target: string): string {
  if (!target.startsWith("/")) throw new ApiError("bad_request", "The request target must be a path");
  const raw = target.split(/[?#]/, 1)[0] ?? "";
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new ApiError("bad_request", "The request path cannot be decoded");
  }
}

export function isApiPath(path: string | undefined): boolean {
  const lower = path?.toLowerCase();
  return lower === "/api" || (lower?.startsWith("/api/") ?? false);
}

function readsOnly(method: string): boolean {
  return method === "GET" || method === "HEAD";
}

export const accessPlugin = fp<AccessOptions>(
  async (app, { publicPort, credentials }) => {
    const pageHost = `${PAGE_HOST}:${publicPort}`;
    const pageOrigin = `http://${pageHost}`;
    const loopbackHosts = new Set([...LOOPBACK_HOSTS, "localhost"].map((host) => describeAddress(host, publicPort)));

    app.addHook("onRequest", async (request, reply) => {
      const { method, headers } = request;
      const route = request.routeOptions.url;
      const isApi = isApiPath(decodedPath(request.url)) || isApiPath(route);

      if (headers.host !== pageHost) {
        if (headers.host !== undefined && loopbackHosts.has(headers.host)) {
          if (route === HEALTH_PATH && readsOnly(method)) return;
          if (readsOnly(method) && !isApi) return reply.redirect(`${pageOrigin}${request.url}`, 308);
        }
        throw new ApiError("misdirected", `Open Oriel at ${pageOrigin}/`);
      }

      const upgrading = headers.upgrade?.toLowerCase() === "websocket";
      if ((!readsOnly(method) || upgrading) && headers.origin !== pageOrigin) {
        throw new ApiError("forbidden", "The Origin header is not Oriel's page");
      }

      if (!isApi) return;
      const open =
        (route === SESSION_PATH && (readsOnly(method) || method === "POST")) ||
        (route === HEALTH_PATH && readsOnly(method));
      if (open) return;
      const key =
        headerValue(headers[KEY_HEADER]) ??
        (upgrading ? credentials.keyFromProtocols(headers["sec-websocket-protocol"]) : undefined);
      if (credentials.signedIn(headers.cookie, key)) return;
      throw new ApiError("unauthorized", "Sign in with the link that npm run link prints");
    });
  },
  { name: "access" },
);
