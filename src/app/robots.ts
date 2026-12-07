import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site-url";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Pages that must stay out of search but are reachable by links
      // (/login, /wind, /flights) are NOT listed here: a robots.txt block
      // hides their noindex tag from Google, so they can stay indexed from
      // links. They carry noindex in their own metadata instead.
      disallow: [
        "/api/",
        "/alerts",
        "/favorites",
        "/profile",
        "/messages",
        "/welcome",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
