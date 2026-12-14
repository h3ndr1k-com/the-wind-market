import { coreUrl } from "@/lib/partner-links";

export interface AdBanner {
  id: string;
  src: string;
  alt: string;
  width: number;
  height: number;
  href?: string;
}

// Add new banners here — drop the image in public/images/ads/ first.
export const AD_BANNERS: AdBanner[] = [
  {
    id: "core-big-air-benchmark",
    src: "/images/ads/core-big-air-benchmark.png",
    alt: "CORE Kiteboarding — The Big Air Benchmark Is Back",
    width: 960,
    height: 194,
    href: coreUrl(),
  },
];

export const activeBanner: AdBanner | null = AD_BANNERS[0] ?? null;
