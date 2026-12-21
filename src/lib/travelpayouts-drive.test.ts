import { describe, expect, it } from "vitest";
import {
  DRIVE_OPT_IN_KEY,
  hasAuthTokenHash,
  hasAuthTokenSearch,
  isDriveEligiblePath,
  isDriveLoadCandidate,
  readDriveOptIn,
  removeDriveOptIn,
  writeDriveOptIn,
} from "./travelpayouts-drive";

class FakeStorage {
  private map = new Map<string, string>();
  getItem(key: string) {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
}

describe("isDriveEligiblePath", () => {
  it("allows public discovery and legal routes", () => {
    expect(isDriveEligiblePath("/")).toBe(true);
    expect(isDriveEligiblePath("/spots")).toBe(true);
    expect(isDriveEligiblePath("/spots/amwaj-yacht-club")).toBe(true);
    expect(isDriveEligiblePath("/deals")).toBe(true);
    expect(isDriveEligiblePath("/blog")).toBe(true);
    expect(isDriveEligiblePath("/guides")).toBe(true);
    expect(isDriveEligiblePath("/privacy")).toBe(true);
  });

  it("rejects auth entry routes, gated pages, and unknown paths", () => {
    expect(isDriveEligiblePath("/login")).toBe(false);
    expect(isDriveEligiblePath("/welcome")).toBe(false);
    expect(isDriveEligiblePath("/auth/setup")).toBe(false);
    expect(isDriveEligiblePath("/auth/callback")).toBe(false);
    expect(isDriveEligiblePath("/profile")).toBe(false);
    expect(isDriveEligiblePath("/favorites")).toBe(false);
    expect(isDriveEligiblePath("/messages")).toBe(false);
    expect(isDriveEligiblePath("/api/search")).toBe(false);
    expect(isDriveEligiblePath("/definitely-not-a-page")).toBe(false);
  });
});

describe("hasAuthTokenHash", () => {
  it("detects Supabase auth tokens in the hash", () => {
    expect(hasAuthTokenHash("#access_token=abc&refresh_token=def&type=invite")).toBe(true);
    expect(hasAuthTokenHash("#access_token=abc")).toBe(true);
    expect(hasAuthTokenHash("#refresh_token=def")).toBe(true);
  });

  it("allows ordinary hashes", () => {
    expect(hasAuthTokenHash("")).toBe(false);
    expect(hasAuthTokenHash("#")).toBe(false);
    expect(hasAuthTokenHash("#foo=bar")).toBe(false);
    expect(hasAuthTokenHash(null)).toBe(false);
    expect(hasAuthTokenHash(undefined)).toBe(false);
  });
});

describe("hasAuthTokenSearch and hasAuthTokenInLocation", () => {
  it("detects Supabase auth tokens in the query string", () => {
    expect(hasAuthTokenSearch("?access_token=abc&refresh_token=def")).toBe(true);
    expect(hasAuthTokenSearch("?access_token=abc")).toBe(true);
    expect(hasAuthTokenSearch("?refresh_token=def")).toBe(true);
    expect(hasAuthTokenSearch("?foo=bar")).toBe(false);
    expect(hasAuthTokenSearch("")).toBe(false);
    expect(hasAuthTokenSearch(null)).toBe(false);
  });
});

describe("Drive opt-in storage", () => {
  it("round-trips allow/decline and rejects junk", () => {
    const storage = new FakeStorage();
    expect(readDriveOptIn(storage)).toBe(null);
    writeDriveOptIn("allow", storage);
    expect(readDriveOptIn(storage)).toBe("allow");
    writeDriveOptIn("decline", storage);
    expect(readDriveOptIn(storage)).toBe("decline");
    storage.setItem("other", "x");
    expect(readDriveOptIn(storage)).toBe("decline");
  });

  it("uses the expected key", () => {
    const storage = new FakeStorage();
    writeDriveOptIn("allow", storage);
    expect(storage.getItem(DRIVE_OPT_IN_KEY)).toBe("allow");
  });

  it("removeDriveOptIn deletes the stored choice", () => {
    const storage = new FakeStorage();
    writeDriveOptIn("allow", storage);
    removeDriveOptIn(storage);
    expect(readDriveOptIn(storage)).toBe(null);
    expect(storage.getItem(DRIVE_OPT_IN_KEY)).toBe(null);
  });
});

describe("isDriveLoadCandidate", () => {
  it("requires an eligible route, opt-in allow, and no auth hash", () => {
    expect(isDriveLoadCandidate({ pathname: "/", optIn: null, authHash: "" })).toBe(false);
    expect(isDriveLoadCandidate({ pathname: "/", optIn: "decline", authHash: "" })).toBe(false);
    expect(isDriveLoadCandidate({ pathname: "/login", optIn: "allow", authHash: "" })).toBe(false);
    expect(isDriveLoadCandidate({ pathname: "/", optIn: "allow", authHash: "#access_token=x" })).toBe(false);
    expect(isDriveLoadCandidate({ pathname: "/", optIn: "allow", authHash: "" })).toBe(true);
    expect(
      isDriveLoadCandidate({
        pathname: "/",
        optIn: "allow",
        authHash: null,
        authSearch: "?access_token=abc&refresh_token=def",
      }),
    ).toBe(false);
  });
});
