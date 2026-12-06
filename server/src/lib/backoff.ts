export const BACKOFF_BASE_MS = 500;
export const BACKOFF_MAX_MS = 10_000;

export type Backoff = (attempt: number) => number;

export function backoffDelayMs(attempt: number, random: () => number = Math.random): number {
  const exponent = Math.min(Math.max(attempt, 0), 16);
  const ceiling = Math.min(BACKOFF_BASE_MS * 2 ** exponent, BACKOFF_MAX_MS);
  return Math.round(ceiling * (1 - random() * 0.5));
}
