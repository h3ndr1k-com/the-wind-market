import { describe, expect, it } from "vitest";
import {
  isLocationNearDuplicateOfSpot,
  preferredLocationCanonicalPath,
} from "./locations-data-helpers";
import { KITE_LOCATIONS, KITE_SPOTS } from "./spots-data";

describe("preferredLocationCanonicalPath", () => {
  it("points single-spot hubs that share the spot id at /spots/{slug}", () => {
    // Find a real sole-spot location with matching id from the catalog.
    const match = KITE_LOCATIONS.find((loc) => {
      const spots = KITE_SPOTS.filter((s) => s.locationSlug === loc.slug);
      return spots.length === 1 && spots[0].id === loc.slug;
    });
    expect(match).toBeTruthy();
    expect(preferredLocationCanonicalPath(match!.slug)).toBe(
      `/spots/${match!.slug}`,
    );
    expect(isLocationNearDuplicateOfSpot(match!.slug)).toBe(true);
  });

  it("keeps multi-spot destination hubs on /locations/{slug}", () => {
    const hub = KITE_LOCATIONS.find((loc) => {
      const spots = KITE_SPOTS.filter((s) => s.locationSlug === loc.slug);
      return spots.length > 1;
    });
    expect(hub).toBeTruthy();
    expect(preferredLocationCanonicalPath(hub!.slug)).toBe(
      `/locations/${hub!.slug}`,
    );
    expect(isLocationNearDuplicateOfSpot(hub!.slug)).toBe(false);
  });
});
