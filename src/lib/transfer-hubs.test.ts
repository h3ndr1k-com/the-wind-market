import { describe, expect, it } from "vitest";
import { KITE_SPOTS, KITE_LOCATIONS } from "./spots-data";
import { getOriginRef } from "./origin-coords";

// Spots reached via a transfer price through the commercial hub, while the
// matching KITE_LOCATIONS entry keeps the physically nearest airport (it is
// rendered to users as "Nearest Airport"). The Notion regenerator carries
// these overrides forward by hand, so lock the split down.
describe("transfer spots price through the hub, not the local strip", () => {
  const withTransfer = KITE_SPOTS.filter((s) => s.transfer);

  it("has transfer spots to check", () => {
    expect(withTransfer.length).toBeGreaterThan(0);
  });

  it("points nearestAirport at the transfer hub", () => {
    for (const spot of withTransfer) {
      expect(spot.nearestAirport, spot.id).toBe(spot.transfer!.fromAirport);
    }
  });

  it("keeps Cocos pricing via PER while the location keeps CCK", () => {
    const cocos = KITE_SPOTS.find((s) => s.id === "cocos-keeling")!;
    expect(cocos.nearestAirport).toBe("PER");
    expect(cocos.transfer?.mode).toBe("flight");
    expect(KITE_LOCATIONS.find((l) => l.slug === "west-island")!.nearestAirport).toBe("CCK");
  });

  // price-estimate.ts proxies an airport by the mean position of its spots, so
  // a hub paired with a far-offshore spot needs real coords or the estimate
  // lands in open ocean. PER + Cocos is ~2900km apart.
  it("gives every transfer hub real coords when its spots are far from it", () => {
    expect(getOriginRef("PER")).not.toBeNull();
  });
});
