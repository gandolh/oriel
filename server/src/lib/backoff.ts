export const BACKOFF_BASE_MS = 500;
export const BACKOFF_MAX_MS = 10_000;

export type Backoff = (attempt: number) => number;

export function backoffDelayMs(attempt: number, random: () => number = Math.random): number {
  const exponent = Math.min(Math.max(attempt, 0), 16);
  const ceiling = Math.min(BACKOFF_BASE_MS * 2 ** exponent, BACKOFF_MAX_MS);
  return Math.round(ceiling * (1 - random() * 0.5));
}

export interface RetryOptions {
  signal: AbortSignal;
  backoff?: Backoff;
  retryable?: (err: unknown) => boolean;
  onFailure?: (err: unknown, attempt: number) => void;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const finish = (): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    timer.unref();
    signal.addEventListener("abort", finish);
  });
}

/**
 * Runs `task` until it succeeds, waiting `backoff(attempt)` between failures. Resolves with `undefined` once the
 * signal is aborted (before a run, during a wait, or when a failure arrives after it). A failure that `retryable`
 * refuses is thrown.
 */
export async function retryWithBackoff<T>(task: () => Promise<T>, options: RetryOptions): Promise<T | undefined> {
  const { signal, backoff = backoffDelayMs, retryable = () => true, onFailure } = options;
  for (let attempt = 0; ; attempt += 1) {
    if (signal.aborted) return undefined;
    try {
      return await task();
    } catch (err) {
      if (signal.aborted) return undefined;
      if (!retryable(err)) throw err;
      onFailure?.(err, attempt);
    }
    await sleep(backoff(attempt), signal);
  }
}
