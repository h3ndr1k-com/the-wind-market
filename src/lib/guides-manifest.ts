import TopKiteSpotsAruba, { frontmatter as fmAruba } from "@/content/guides/top-kite-spots-aruba.mdx";
import type { ComponentType } from "react";

export interface GuideFrontmatter {
  title: string;
  description: string;
  publishedAt: string;
  updatedAt?: string;
  spotIds?: string[];
  destinationIds?: string[];
  tags?: string[];
  hero?: string;
}

export interface GuideEntry {
  slug: string;
  Component: ComponentType<Record<string, unknown>>;
  frontmatter: GuideFrontmatter;
}

export const GUIDE_MANIFEST: Record<string, GuideEntry> = {
  "top-kite-spots-aruba": {
    slug: "top-kite-spots-aruba",
    Component: TopKiteSpotsAruba,
    frontmatter: fmAruba as unknown as GuideFrontmatter,
  },
};
