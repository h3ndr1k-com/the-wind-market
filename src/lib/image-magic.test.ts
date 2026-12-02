import { describe, expect, it } from "vitest";
import { matchesDeclaredImageMime, sniffImageMime } from "./image-magic";

describe("sniffImageMime", () => {
  it("detects jpeg / png / webp magic bytes", () => {
    expect(sniffImageMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(
      sniffImageMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ).toBe("image/png");
    expect(
      sniffImageMime(
        Buffer.from([
          0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
        ]),
      ),
    ).toBe("image/webp");
  });

  it("rejects mismatched or unknown payloads", () => {
    const html = Buffer.from("<!doctype html><svg></svg>", "utf8");
    expect(sniffImageMime(html)).toBeNull();
    expect(matchesDeclaredImageMime(html, "image/jpeg")).toBe(false);
    expect(
      matchesDeclaredImageMime(Buffer.from([0xff, 0xd8, 0xff]), "image/png"),
    ).toBe(false);
    expect(
      matchesDeclaredImageMime(Buffer.from([0xff, 0xd8, 0xff]), "image/jpeg"),
    ).toBe(true);
  });
});
