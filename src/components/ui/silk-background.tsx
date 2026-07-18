"use client";

import { useEffect, useRef } from "react";

type SilkBackgroundProps = {
  baseColor?: { r: number; g: number; b: number };
  gradient?: [string, string, string];
  className?: string;
};

export function SilkBackground({
  baseColor = { r: 41, g: 151, b: 255 },
  gradient = ["#02040a", "#0a1a3a", "#0040dd"],
  className,
}: SilkBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // This effect paints every pixel in JavaScript. Even at a capped DPR it
    // consumed ~15 seconds of throttled-mobile main-thread time in Lighthouse,
    // delaying the text LCP and making the page unresponsive. Mobile gets the
    // lightweight CSS atmosphere supplied by the parent instead; the canvas is
    // a desktop-only enhancement.
    if (window.matchMedia("(max-width: 767px)").matches) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const parent = canvas.parentElement;
    if (!parent) return;

    // Per-pixel noise recomputed every frame is a heavy main-thread loop. Skip
    // the animation loop for users who asked for reduced motion (and on devices
    // that honor it) — render a single static frame instead. Accessibility win
    // and a battery/jank win on low-end mobile.
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    let time = 0;
    const speed = 0.02;
    const scale = 2;
    const noiseIntensity = 0.8;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const { width, height } = parent.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(parent);

    const noise = (x: number, y: number) => {
      const G = 2.71828;
      const rx = G * Math.sin(G * x);
      const ry = G * Math.sin(G * y);
      return (rx * ry * (1 + x)) % 1;
    };

    const animate = () => {
      const w = canvas.width;
      const h = canvas.height;

      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, gradient[0]);
      bg.addColorStop(0.5, gradient[1]);
      bg.addColorStop(1, gradient[2]);
      ctx.fillStyle = bg;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillRect(0, 0, w, h);

      const imageData = ctx.createImageData(w, h);
      const data = imageData.data;

      for (let x = 0; x < w; x += 2) {
        for (let y = 0; y < h; y += 2) {
          const u = (x / w) * scale;
          const v = (y / h) * scale;
          const tOffset = speed * time;
          const tex_x = u;
          const tex_y = v + 0.03 * Math.sin(8.0 * tex_x - tOffset);

          const pattern =
            0.6 +
            0.4 *
              Math.sin(
                5.0 *
                  (tex_x +
                    tex_y +
                    Math.cos(3.0 * tex_x + 5.0 * tex_y) +
                    0.02 * tOffset) +
                  Math.sin(20.0 * (tex_x + tex_y - 0.1 * tOffset))
              );

          const rnd = noise(x, y);
          const intensity = Math.max(0, pattern - (rnd / 15.0) * noiseIntensity);

          const r = Math.floor(baseColor.r * intensity);
          const g = Math.floor(baseColor.g * intensity);
          const b = Math.floor(baseColor.b * intensity);

          const idx = (y * w + x) * 4;
          if (idx < data.length) {
            data[idx] = r;
            data[idx + 1] = g;
            data[idx + 2] = b;
            data[idx + 3] = 180;
          }
        }
      }
      ctx.putImageData(imageData, 0, 0);

      const overlay = ctx.createRadialGradient(
        w / 2,
        h / 2,
        0,
        w / 2,
        h / 2,
        Math.max(w, h) / 2
      );
      overlay.addColorStop(0, "rgba(0, 0, 0, 0.1)");
      overlay.addColorStop(1, "rgba(0, 0, 0, 0.4)");
      ctx.fillStyle = overlay;
      ctx.fillRect(0, 0, w, h);

      time += 1;
      if (!reducedMotion) rafRef.current = requestAnimationFrame(animate);
    };

    animate();

    return () => {
      ro.disconnect();
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [baseColor, gradient]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={
        className ?? "absolute inset-0 h-full w-full pointer-events-none"
      }
    />
  );
}
