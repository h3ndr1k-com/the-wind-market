import { describe, expect, it } from "vitest";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";

describe("sitemap + robots host", () => {
  it("emits www loc URLs and a www sitemap pointer", () => {
    const entries = sitemap();
    expect(entries.length).toBeGreaterThan(100);
    for (const entry of entries) {
      expect(entry.url.startsWith("https://www.thewindmarket.com/")).toBe(true);
    }
    const bots = robots();
    expect(bots.sitemap).toBe("https://www.thewindmarket.com/sitemap.xml");
  });

  it("includes public discovery routes", () => {
    const urls = sitemap().map((e) => e.url);
    expect(urls).toContain("https://www.thewindmarket.com/");
    expect(urls).toContain("https://www.thewindmarket.com/guides");
    expect(urls).toContain("https://www.thewindmarket.com/spots/amwaj-yatch-club");
  });
});
