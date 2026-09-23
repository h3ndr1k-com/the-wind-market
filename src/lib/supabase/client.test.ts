import { afterEach, describe, expect, it, vi } from "vitest";

describe("createBrowserSupabaseClient", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalKey;
    vi.resetModules();
  });

  it("returns null without throwing when public env is unset", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    vi.resetModules();
    const { createBrowserSupabaseClient, isSupabaseBrowserConfigured } =
      await import("./client");
    expect(isSupabaseBrowserConfigured()).toBe(false);
    expect(createBrowserSupabaseClient()).toBeNull();
  });

  it("returns a client when URL and anon key are set", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    vi.resetModules();
    const { createBrowserSupabaseClient, isSupabaseBrowserConfigured } =
      await import("./client");
    expect(isSupabaseBrowserConfigured()).toBe(true);
    const client = createBrowserSupabaseClient();
    expect(client).not.toBeNull();
    expect(client?.auth).toBeDefined();
  });
});
