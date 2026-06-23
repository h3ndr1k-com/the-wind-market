import { ImageResponse } from "next/og";
import { getAllGuideSlugs, getGuideBySlug } from "@/lib/guides";

export const runtime = "nodejs";
export const alt = "The Wind Market guide";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export async function generateStaticParams() {
  return getAllGuideSlugs().map((slug) => ({ slug }));
}

export default async function OpengraphImage({
  params,
}: {
  params: { slug: string };
}) {
  const guide = getGuideBySlug(params.slug);
  const title = guide?.frontmatter.title ?? "The Wind Market";
  const description = guide?.frontmatter.description ?? "Wind-first kite travel guides";

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "linear-gradient(135deg, #02040a 0%, #0c162a 60%, #0040dd 100%)",
          color: "#ffffff",
          padding: "72px",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ fontSize: 28, opacity: 0.7, display: "flex" }}>
          The Wind Market — Guides
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ fontSize: 72, fontWeight: 700, lineHeight: 1.1 }}>{title}</div>
          <div style={{ fontSize: 30, opacity: 0.85, lineHeight: 1.3 }}>{description}</div>
        </div>
        <div style={{ fontSize: 24, opacity: 0.6, display: "flex" }}>
          thewindmarket.com
        </div>
      </div>
    ),
    { ...size },
  );
}
