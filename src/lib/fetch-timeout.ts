/** Default client timeout for inbox / conversation fetches. */
export const MESSAGES_FETCH_TIMEOUT_MS = 12_000;

/**
 * Fetch that always settles — AbortSignal.timeout so a hung API cannot leave
 * Favorites / Messages spinners spinning indefinitely.
 */
export function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = MESSAGES_FETCH_TIMEOUT_MS,
): Promise<Response> {
  const signal = AbortSignal.timeout(timeoutMs);
  if (!init.signal) {
    return fetch(input, { ...init, signal });
  }
  const merged = AbortSignal.any([init.signal, signal]);
  return fetch(input, { ...init, signal: merged });
}
