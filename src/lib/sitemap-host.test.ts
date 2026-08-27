import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import { SITE_URL } from "./site-url";

describe("robots host", () => {
  it("points Sitemap at the www canonical origin", () => {
    expect(SITE_URL).toBe("https://www.thewindmarket.com");
    expect(robots().sitemap).toBe("https://www.thewindmarket.com/sitemap.xml");
  });
});
