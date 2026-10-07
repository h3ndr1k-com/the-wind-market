import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchWithTimeout, MESSAGES_FETCH_TIMEOUT_MS } from "./fetch-timeout";

describe("fetchWithTimeout", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("aborts when the request exceeds the timeout", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(init.signal!.reason ?? new DOMException("Aborted", "AbortError"));
          });
        });
      }),
    );

    const pending = fetchWithTimeout("/api/messages/conversations", {
      credentials: "include",
    }, 100);
    const expectation = expect(pending).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(100);
    await expectation;
  });

  it("exports a bounded messages timeout (under one minute)", () => {
    expect(MESSAGES_FETCH_TIMEOUT_MS).toBeGreaterThan(0);
    expect(MESSAGES_FETCH_TIMEOUT_MS).toBeLessThan(60_000);
  });
});
