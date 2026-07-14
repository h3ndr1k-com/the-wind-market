import Image from "next/image";
import type { AdBanner } from "@/lib/ads-config";

export function AdBannerStrip({ banner }: { banner: AdBanner }) {
  const image = (
    <Image
      src={banner.src}
      alt={banner.alt}
      width={banner.width}
      height={banner.height}
      className="w-full h-auto rounded-2xl"
      sizes="(min-width: 768px) 1152px, 100vw"
    />
  );

  return (
    <div className="px-6 md:px-12 mb-8 max-w-6xl mx-auto w-full">
      {banner.href ? (
        <a href={banner.href} target="_blank" rel="noopener noreferrer sponsored">
          {image}
        </a>
      ) : (
        image
      )}
    </div>
  );
}
