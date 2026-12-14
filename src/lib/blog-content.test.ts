import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getBlogCategory } from "./blog-categories";
import { CORE_SECTIONS } from "./partner-links";
import { getSpotImage } from "./spot-images";
import { getSpotById } from "./spots-db";

const blog = join(process.cwd(), "src/content/blog");
const files = readdirSync(blog).filter((name) => name.endsWith(".mdx"));
const posts = new Set(files.map((f) => f.replace(/\.mdx$/, "")));

for (const file of files) {
  const body = readFileSync(join(blog, file), "utf8");
  const field = (name: string) => body.match(new RegExp(`^\\s*${name}:\\s*"([^"]+)"`, "m"))?.[1];

  describe(file, () => {
    it("has a known category", () => {
      expect(getBlogCategory(field("category")), field("category")).toBeDefined();
    });

    it("has a header image that exists in public/", () => {
      const hero = field("hero");
      expect(hero, "hero").toMatch(/^\/images\/blog\/headers\/[\w-]+\.(jpg|png|webp)$/);
      expect(existsSync(join(process.cwd(), "public", hero!)), hero).toBe(true);
    });

    it("links to Core only through core: sections", () => {
      expect(body).not.toMatch(/corekitescanada\.com/i);
      for (const [, section] of body.matchAll(/\]\(core:([\w-]+)\)/g)) {
        expect(Object.hasOwn(CORE_SECTIONS, section), section).toBe(true);
      }
      for (const [, section] of body.matchAll(/<CoreLink to="([\w-]+)"/g)) {
        expect(Object.hasOwn(CORE_SECTIONS, section), section).toBe(true);
      }
    });

    it("discloses the partnership when it links to Core", () => {
      if (/\]\(core:|<CoreLink/.test(body)) expect(body).toContain("<PartnerNote");
    });

    it("maps and links only real spots and posts", () => {
      for (const [, ids] of body.matchAll(/<GuideMap\s+ids=\{\[([^\]]+)\]\}/g)) {
        for (const [, id] of ids.matchAll(/"([\w-]+)"/g)) expect(getSpotById(id), id).toBeDefined();
      }
      for (const [, slug] of body.matchAll(/\]\(\/blog\/([\w-]+)\)/g)) expect(posts.has(slug), slug).toBe(true);
    });

    it("shows a real photo, not the stock beach, for every spot card", () => {
      for (const [, id] of body.matchAll(/<SpotCard\s+id="([\w-]+)"/g)) {
        expect(getSpotById(id), id).toBeDefined();
        expect(getSpotImage(id), id).not.toContain("images.unsplash.com");
      }
    });
  });
}
