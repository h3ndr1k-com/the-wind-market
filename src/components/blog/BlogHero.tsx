import Image from "next/image";
import type { BlogFrontmatter } from "@/lib/blog-manifest";

interface BlogHeroProps {
  src?: string;
  alt: string;
  credit?: BlogFrontmatter["heroCredit"];
}

/** Big header image at the top of every post. Posts without `hero` get a flat placeholder in the same palette. */
export function BlogHero({ src, alt, credit }: BlogHeroProps) {
  const image = (
    <div className="relative aspect-[16/9] w-full overflow-hidden rounded-2xl bg-surface-container ring-1 ring-black/5">
      {src ? (
        <Image
          src={src}
          alt={alt}
          fill
          priority
          sizes="(min-width: 768px) 768px, 100vw"
          className={credit ? "object-contain" : "object-cover"}
        />
      ) : (
        <svg viewBox="0 0 1600 900" className="h-full w-full" role="img" aria-label={alt}>
          <defs>
            <linearGradient id="blog-hero-sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#1f8fd6" />
              <stop offset="1" stopColor="#a9e4f2" />
            </linearGradient>
          </defs>
          <rect width="1600" height="900" fill="url(#blog-hero-sky)" />
          <rect y="610" width="1600" height="290" fill="#14b3c4" />
          <path d="M0 820 C400 760 900 880 1600 780 L1600 900 L0 900 Z" fill="#f3dcb4" />
          <path d="M1060 260 C1160 150 1350 150 1440 260" stroke="#ff7a66" strokeWidth="46" fill="none" strokeLinecap="round" />
        </svg>
      )}
    </div>
  );

  return credit ? (
    <figure className="mb-8">
      {image}
      <figcaption className="mt-2 text-sm text-on-surface-variant">
        {credit.label} Photo: {credit.author},{" "}
        <a className="text-primary underline" href={credit.licenseUrl}>{credit.license}</a>
        {", "}
        <a className="text-primary underline" href={credit.sourceUrl}>source</a>.
      </figcaption>
    </figure>
  ) : (
    <div className="mb-8">{image}</div>
  );
}
