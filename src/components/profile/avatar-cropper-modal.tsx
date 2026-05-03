"use client";

import { useCallback, useState } from "react";
import Cropper, { Area } from "react-easy-crop";

interface AvatarCropperModalProps {
  /** Source image — typically an object-URL from the file picker. */
  imageSrc: string;
  /** Pixel size of the final encoded JPEG (square). 256px keeps profile data well under localStorage's ~5MB cap. */
  outputSize?: number;
  /** Called with the cropped result (data URL, image/jpeg) when the user confirms. */
  onConfirm: (dataUrl: string) => void;
  /** Called when the user cancels — caller should drop the picked file. */
  onCancel: () => void;
}

// Crop the source image to the user-selected area and re-encode as JPEG.
// Runs entirely client-side via canvas — no upload, no API call.
async function cropToDataUrl(
  imageSrc: string,
  area: Area,
  outputSize: number,
): Promise<string> {
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => res(el);
    el.onerror = rej;
    el.src = imageSrc;
  });
  const canvas = document.createElement("canvas");
  canvas.width = outputSize;
  canvas.height = outputSize;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas unsupported");
  ctx.drawImage(
    img,
    area.x,
    area.y,
    area.width,
    area.height,
    0,
    0,
    outputSize,
    outputSize,
  );
  return canvas.toDataURL("image/jpeg", 0.85);
}

export function AvatarCropperModal({
  imageSrc,
  outputSize = 256,
  onConfirm,
  onCancel,
}: AvatarCropperModalProps) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPx, setCroppedAreaPx] = useState<Area | null>(null);
  const [busy, setBusy] = useState(false);

  // react-easy-crop fires this on every drag/zoom — we only care about the
  // final pixel area, so we stash it and read on confirm.
  const onCropComplete = useCallback((_pct: Area, px: Area) => {
    setCroppedAreaPx(px);
  }, []);

  const handleConfirm = async () => {
    if (!croppedAreaPx) return;
    setBusy(true);
    try {
      const dataUrl = await cropToDataUrl(imageSrc, croppedAreaPx, outputSize);
      onConfirm(dataUrl);
    } catch {
      // Decode failure: bail without saving. The picker stays open so the
      // user can try a different file.
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Adjust profile photo"
    >
      {/* max-h-[95vh] + flex column means the footer (Save button) is
          always visible — the crop stage shrinks to fit instead of
          pushing actions off-screen on short viewports. */}
      <div className="w-full max-w-md max-h-[95vh] bg-surface-container-high rounded-3xl shadow-2xl overflow-hidden flex flex-col">
        <header className="px-6 pt-5 pb-3 flex items-center justify-between shrink-0">
          <h2 className="text-sm font-headline font-bold uppercase tracking-[0.2em] text-on-surface">
            Adjust photo
          </h2>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-full p-1.5 text-on-surface-variant hover:bg-surface-container-highest transition-colors"
            aria-label="Cancel"
          >
            <span className="material-symbols-outlined text-base">close</span>
          </button>
        </header>

        {/* Crop stage — flex-1 so it takes the remaining space after the
            fixed-size header/slider/footer. min-h floors it on tall
            screens; max-h ceiling keeps it usable on big desktops. */}
        <div className="relative w-full flex-1 min-h-[260px] max-h-[420px] bg-black">
          <Cropper
            image={imageSrc}
            crop={crop}
            zoom={zoom}
            aspect={1}
            cropShape="round"
            showGrid={false}
            minZoom={1}
            maxZoom={4}
            zoomSpeed={0.5}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onCropComplete={onCropComplete}
            classes={{
              containerClassName: "rounded-none",
              cropAreaClassName: "border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]",
            }}
          />
        </div>

        {/* Zoom slider — explicit affordance for users who don't know they
            can pinch. Uses native range so it inherits accent-primary. */}
        <div className="px-6 pt-4 shrink-0">
          <label className="flex items-center gap-3 text-xs uppercase tracking-widest text-on-surface-variant">
            <span className="material-symbols-outlined text-base">zoom_out</span>
            <input
              type="range"
              min={1}
              max={4}
              step={0.01}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="flex-1 accent-primary"
              aria-label="Zoom"
            />
            <span className="material-symbols-outlined text-base">zoom_in</span>
          </label>
        </div>

        <p className="px-6 pt-2 text-[11px] text-on-surface-variant/60 text-center shrink-0">
          Drag to reposition · Pinch or use the slider to zoom
        </p>

        <footer className="px-6 pt-4 pb-5 flex items-center justify-end gap-3 shrink-0 bg-surface-container-high">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-sm text-on-surface-variant hover:text-on-surface transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={busy || !croppedAreaPx}
            className="rounded-full bg-primary text-on-primary px-5 py-2 text-sm font-bold uppercase tracking-widest shadow-md hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {busy ? "Saving…" : "Save"}
          </button>
        </footer>
      </div>
    </div>
  );
}
