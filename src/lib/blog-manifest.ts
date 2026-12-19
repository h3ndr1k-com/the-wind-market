import TarifaGuide, { frontmatter as fmTarifa } from "@/content/blog/tarifa-kite-spot-guide.mdx";
import KiteSize, { frontmatter as fmKiteSize } from "@/content/blog/how-to-choose-kite-size.mdx";
import BudgetDests, { frontmatter as fmBudget } from "@/content/blog/best-kite-destinations-under-1000-euros.mdx";
import BeginnerTips, { frontmatter as fmBeginner } from "@/content/blog/beginner-kite-tips-first-sessions.mdx";
import YearRound, { frontmatter as fmYearRound } from "@/content/blog/kite-spots-all-year-round.mdx";
import type { ComponentType } from "react";

export interface BlogFrontmatter {
  title: string;
  description: string;
  publishedAt: string;
  updatedAt?: string;
  tags?: string[];
  category?: string;
  /** Header image under /public, e.g. /images/blog/headers/<slug>.jpg */
  hero?: string;
  /** Describes the header image for screen readers. Defaults to the title. */
  heroAlt?: string;
  heroCredit?: {
    label: string;
    author: string;
    license: string;
    licenseUrl: string;
    sourceUrl: string;
  };
  /** Spot ids this post is a guide for — used on spot detail "About" CTAs. */
  spotIds?: string[];
}

export interface BlogEntry {
  slug: string;
  Component: ComponentType<Record<string, unknown>>;
  frontmatter: BlogFrontmatter;
}

export const BLOG_MANIFEST: Record<string, BlogEntry> = {
  "kite-spots-all-year-round": {
    slug: "kite-spots-all-year-round",
    Component: YearRound,
    frontmatter: fmYearRound as unknown as BlogFrontmatter,
  },
  "tarifa-kite-spot-guide": {
    slug: "tarifa-kite-spot-guide",
    Component: TarifaGuide,
    frontmatter: fmTarifa as unknown as BlogFrontmatter,
  },
  "how-to-choose-kite-size": {
    slug: "how-to-choose-kite-size",
    Component: KiteSize,
    frontmatter: fmKiteSize as unknown as BlogFrontmatter,
  },
  "best-kite-destinations-under-1000-euros": {
    slug: "best-kite-destinations-under-1000-euros",
    Component: BudgetDests,
    frontmatter: fmBudget as unknown as BlogFrontmatter,
  },
  "beginner-kite-tips-first-sessions": {
    slug: "beginner-kite-tips-first-sessions",
    Component: BeginnerTips,
    frontmatter: fmBeginner as unknown as BlogFrontmatter,
  },
};
