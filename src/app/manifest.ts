import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "The Wind Market",
    short_name: "Wind Market",
    description:
      "Find the best wind for your money — wind-first kitesurf travel planning that's actually bookable.",
    start_url: "/",
    display: "standalone",
    background_color: "#0e131e",
    theme_color: "#0e131e",
    categories: ["travel", "sports", "weather"],
    icons: [{ src: "/favicon.ico", sizes: "any", type: "image/x-icon" }],
  };
}
