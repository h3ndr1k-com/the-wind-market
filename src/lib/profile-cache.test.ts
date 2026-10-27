import { describe, expect, it } from "vitest";
import {
  PROFILE_CACHE_OWNER_KEY,
  PROFILE_STORAGE_KEY,
  hasSupabaseAuthCookie,
  markProfileCacheOwner,
  releaseAccountProfileCache,
} from "./profile-cache";

function memoryStorage(seed: Record<string, string> = {}) {
  const map = new Map(Object.entries(seed));
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

const accountCache = {
  [PROFILE_STORAGE_KEY]: JSON.stringify({ name: "Rider A", homeAirport: "YUL" }),
  [`${PROFILE_STORAGE_KEY}:local`]: JSON.stringify({ phone: "123" }),
  [`${PROFILE_STORAGE_KEY}:avatar`]: "data:image/png;base64,AAA",
  [PROFILE_CACHE_OWNER_KEY]: "user-a",
};

describe("releaseAccountProfileCache", () => {
  it("clears the previous account's cache on sign-out", () => {
    const storage = memoryStorage(accountCache);
    expect(releaseAccountProfileCache(storage, null)).toBe(true);
    expect(storage.map.size).toBe(0);
  });

  it("clears the cache when a different account signs in", () => {
    const storage = memoryStorage(accountCache);
    expect(releaseAccountProfileCache(storage, "user-b")).toBe(true);
    expect(storage.getItem(PROFILE_STORAGE_KEY)).toBeNull();
  });

  it("keeps the cache for the same account", () => {
    const storage = memoryStorage(accountCache);
    expect(releaseAccountProfileCache(storage, "user-a")).toBe(false);
    expect(storage.getItem(PROFILE_STORAGE_KEY)).toContain("Rider A");
  });

  it("keeps an anonymous cache so it can migrate into a new account", () => {
    const storage = memoryStorage({
      [PROFILE_STORAGE_KEY]: JSON.stringify({ homeAirport: "LIS" }),
    });
    expect(releaseAccountProfileCache(storage, "user-b")).toBe(false);
    expect(releaseAccountProfileCache(storage, null)).toBe(false);
    expect(storage.getItem(PROFILE_STORAGE_KEY)).toContain("LIS");
  });

  it("marks ownership so a later sign-out releases it", () => {
    const storage = memoryStorage({
      [PROFILE_STORAGE_KEY]: JSON.stringify({ homeAirport: "LIS" }),
    });
    markProfileCacheOwner(storage, "user-b");
    expect(releaseAccountProfileCache(storage, null)).toBe(true);
    expect(storage.getItem(PROFILE_STORAGE_KEY)).toBeNull();
  });
});

describe("hasSupabaseAuthCookie", () => {
  it("detects plain and chunked Supabase auth cookies", () => {
    expect(hasSupabaseAuthCookie("theme=dark; sb-abc-auth-token=xyz")).toBe(true);
    expect(hasSupabaseAuthCookie("sb-abc-auth-token.0=xyz")).toBe(true);
  });

  it("ignores unrelated cookies", () => {
    expect(hasSupabaseAuthCookie("")).toBe(false);
    expect(hasSupabaseAuthCookie("theme=dark; xsb-abc-auth-token=1")).toBe(false);
    expect(hasSupabaseAuthCookie("sb-abc-code-verifier=1")).toBe(false);
  });
});
