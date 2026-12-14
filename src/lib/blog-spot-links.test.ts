import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { getSpotById } from "./spots-db";

const blog = join(process.cwd(), "src/content/blog");
for (const file of readdirSync(blog).filter((name) => name.endsWith(".mdx"))) {
  it(`${file} links to existing spots`, () => {
    const body = readFileSync(join(blog, file), "utf8");
    for (const [, id] of body.matchAll(/(?:\]\(\/spots\/|<SpotCard id=")([\w-]+)/g)) {
      expect(getSpotById(id), id).toBeDefined();
    }
  });
}
