import type { PhotoCredit } from "@/lib/spot-image-credits";

export function PhotoCreditLine({ credit, className }: { credit: PhotoCredit; className?: string }) {
  return (
    <p data-testid="photo-credit" className={`not-prose m-0 text-[11px] leading-snug ${className ?? ""}`}>
      Photo:{" "}
      <a href={credit.source} target="_blank" rel="noopener noreferrer" className="underline">
        {credit.author}
      </a>
      ,{" "}
      {credit.licenseUrl ? (
        <a href={credit.licenseUrl} target="_blank" rel="noopener noreferrer" className="underline">
          {credit.license}
        </a>
      ) : (
        credit.license
      )}
      , via Wikimedia Commons (cropped)
    </p>
  );
}
