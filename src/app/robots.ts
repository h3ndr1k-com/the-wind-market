import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site-url";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Pages that must drop out of search (/login) are NOT listed here: a
      // robots.txt block hides their noindex tag from Google, so they stay
      // indexed from links. They carry noindex,follow in their metadata.
      disallow: [
        "/api/",
        "/alerts",
        "/favorites",
        "/profile",
        "/messages",
        "/welcome",
        "/wind",
        "/flights",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
