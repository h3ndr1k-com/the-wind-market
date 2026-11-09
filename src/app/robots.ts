import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site-url";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/alerts",
        "/favorites",
        "/profile",
        "/messages",
        "/login",
        "/welcome",
        "/wind",
        "/flights",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
