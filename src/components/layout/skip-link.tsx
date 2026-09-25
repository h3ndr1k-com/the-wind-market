"use client";

export function SkipLink() {
  return (
    <a
      href="#main-content"
      className="skip-link"
      onClick={(event) => {
        const main = document.getElementById("main-content");
        if (!main) return;
        // Hash navigation does not reliably move focus on mobile Chromium
        // (Playwright Pixel 7). tabindex=-1 is the skip-target contract.
        event.preventDefault();
        main.focus();
      }}
    >
      Skip to main content
    </a>
  );
}
