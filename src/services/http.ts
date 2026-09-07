const DEFAULT_TIMEOUT_MS = 20000;
const MAX_ATTEMPTS = 2;

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

/**
 * Wraps a network call (fetch or File.upload) with a timeout and one automatic retry.
 * Without this, a slow/stalled connection leaves the caller waiting on a promise that may
 * never settle, with no feedback beyond a stuck loading spinner.
 *
 * `timeoutMs` should be sized to the call - a small JSON request and a multi-second audio
 * upload don't need the same allowance. There's no reliable progress-based reset available
 * here: expo-file-system's `File.upload()` doesn't wire `onProgress` (only its separate
 * `createUploadTask()` flow does), so a flat per-attempt cap is the honest option.
 *
 * Distinguishes our own timeout firing (AbortError) from every other failure (no connectivity,
 * DNS failure, etc.) so the final message reflects what actually happened instead of always
 * saying "timed out" - a raw platform exception like "java.net.UnknownHostException: ..."
 * resolves instantly, it doesn't wait out the timeout, so mislabeling it hides the real cause.
 */
export async function withFriendlyNetworkError<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await operation(controller.signal);
    } catch (err) {
      lastError = err;
    } finally {
      clearTimeout(timeout);
    }
  }

  if (isAbortError(lastError)) {
    throw new Error('Request timed out. Check your connection and try again.');
  }
  throw new Error('No internet connection. Check your network and try again.');
}
