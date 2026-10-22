import { describe, expect, it } from "vitest";
import { toURLSearchParams } from "./url-search-params";

describe("toURLSearchParams", () => {
  it("keeps every set param so editing one filter preserves the rest", () => {
    const params = toURLSearchParams({ trip_len: "5", months: "Aug", origin: "YUL", empty: "", missing: undefined });
    params.set("months", "Sep");
    expect(params.toString()).toBe("trip_len=5&months=Sep&origin=YUL");
  });
});
