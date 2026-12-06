export type LinkInAddress = { kind: "code"; code: string } | { kind: "old" } | null;

export function linkFromHash(hash: string): LinkInAddress {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const code = params.get("code");
  if (code !== null && code !== "") return { kind: "code", code };
  const old = params.get("token");
  return old !== null && old !== "" ? { kind: "old" } : null;
}
