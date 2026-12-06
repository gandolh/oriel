export const LOOPBACK_HOSTS: readonly [string, ...string[]] = ["127.0.0.1", "::1"];

export function describeAddress(host: string, port: number): string {
  return host.includes(":") ? `[${host}]:${port}` : `${host}:${port}`;
}
