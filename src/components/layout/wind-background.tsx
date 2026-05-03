"use client";

/**
 * Global wind background — atmospheric, restrained.
 *
 * Elements:
 *   1. Deep navy floor (#02040a) — very very dark blue/black.
 *   2. Top left soft blue gradient blob.
 *   3. Top right soft blue gradient blob.
 *
 * Both blobs animate using the `flag-wave` animation to give a subtle, fluid motion.
 */
export function WindBackground() {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 -z-10 overflow-hidden pointer-events-none"
      style={{ background: "#02040a" }}
    >
      {/* Top Left Gradient Blob */}
      <div
        className="absolute animate-flag-wave"
        style={{
          top: "-15%",
          left: "-10%",
          width: "70vw",
          height: "70vw",
          maxWidth: "900px",
          maxHeight: "900px",
          background:
            "radial-gradient(circle at center, rgba(41,151,255,0.12) 0%, rgba(41,151,255,0.03) 40%, transparent 70%)",
          filter: "blur(60px)",
          willChange: "transform, border-radius",
        }}
      />

      {/* Top Right Gradient Blob */}
      <div
        className="absolute animate-flag-wave"
        style={{
          top: "-10%",
          right: "-15%",
          width: "80vw",
          height: "80vw",
          maxWidth: "1100px",
          maxHeight: "1100px",
          background:
            "radial-gradient(circle at center, rgba(41,151,255,0.1) 0%, rgba(41,151,255,0.02) 40%, transparent 70%)",
          filter: "blur(70px)",
          animationDelay: "-5s",
          willChange: "transform, border-radius",
        }}
      />

      {/* Soft vignette pulls focus to center */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse at center, transparent 20%, rgba(2,4,10,0.85) 100%)",
        }}
      />
    </div>
  );
}
