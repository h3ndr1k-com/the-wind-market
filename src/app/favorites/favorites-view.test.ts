import { describe, expect, it } from "vitest";
import { favoritesView } from "./favorites-view";

describe("favoritesView", () => {
  it("shows cached favorites before the session check finishes", () => {
    expect(favoritesView(false, false, 3)).toBe("journal");
    expect(favoritesView(false, true, 3)).toBe("journal");
  });
  it("never shows the empty state before the session check finishes", () => {
    expect(favoritesView(false, false, 0)).toBe("skeleton");
    expect(favoritesView(false, true, 0)).toBe("timeout");
  });
  it("shows the empty state once mounted with no favorites", () => {
    expect(favoritesView(true, false, 0)).toBe("empty");
    expect(favoritesView(true, false, 2)).toBe("journal");
  });
});
