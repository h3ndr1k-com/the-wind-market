"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  DriveOptIn,
  injectDriveScript,
  isDriveEligiblePath,
  isDriveLoadCandidate,
  readDriveOptIn,
  removeDriveOptIn,
  writeDriveOptIn,
} from "@/lib/travelpayouts-drive";

// Travelpayouts Drive consent gate.
//
// Drive is a third-party tracker that starts tracking immediately once its
// script is loaded and reads the page hash. To keep it from running on
// auth URLs (which carry Supabase invite/recovery tokens in the hash) or
// on signed-in sessions, and because Drive has no built-in opt-out, the
// script is only injected for eligible public documents, only after an
// explicit opt-in, and withdrawal is revoked with a hard reload (removing
// the script element would not stop already-running code).
//
// While Drive is active in a document, clicks that would navigate to a
// non-eligible route are turned into full (main-frame) navigations, so
// the account route never renders in the Drive document.
export function TravelpayoutsDrive() {
  const pathname = usePathname();

  const [optIn, setOptIn] = useState<DriveOptIn | null>(null);
  const [decided, setDecided] = useState(false);
  const [driveActive, setDriveActive] = useState(false);
  const driveActiveRef = useRef(false);

  // Read the stored opt-in once per document.
  useEffect(() => {
    setOptIn(readDriveOptIn(window.localStorage));
    setDecided(true);
  }, []);

  // Load the Drive script for the current document once the visitor
  // opted in and the current route is eligible, the URL carries no
  // auth tokens, and the visitor is not signed in.
  useEffect(() => {
    if (!decided || optIn !== "allow") return;
    if (
      !isDriveLoadCandidate({
        pathname,
        optIn,
        authHash: window.location.hash,
        authSearch: window.location.search,
      })
    ) {
      return;
    }
    injectDriveScript();
    driveActiveRef.current = true;
    setDriveActive(true);
  }, [decided, optIn, pathname]);

  // While Drive is active in this document, clicks on links to
  // non-eligible routes must not soft-navigate; they become full
  // navigations so the new document never runs Drive.
  useEffect(() => {
    if (!driveActive) return;
    function onClick(e: MouseEvent) {
      const target = e.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a");
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href) return;
      let url: URL;
      try {
        url = new URL(href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (isDriveEligiblePath(url.pathname)) return;
      e.preventDefault();
      // Stop the click from reaching React's Link handlers, which
      // would soft-navigate within the same document.
      e.stopPropagation();
      window.location.assign(url.href);
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [driveActive]);

  // The banner and the withdraw/change controls only appear on eligible
  // public pages (account/auth routes never show them).
  if (!isDriveEligiblePath(pathname) || !decided) return null;

  if (optIn === null) {
    const handleAllow = () => {
      writeDriveOptIn("allow", window.localStorage);
      setOptIn("allow");
    };
    const handleDecline = () => {
      writeDriveOptIn("decline", window.localStorage);
      setOptIn("decline");
    };
    return (
      <div
        role="dialog"
        aria-label="Travelpayouts Drive consent"
        className="mx-4 my-2 rounded-2xl bg-surface-container-low p-4 text-on-surface"
      >
        <p className="mb-2">
          The Wind Market may load Travelpayouts Drive, a third-party
          tracker. Drive starts tracking immediately once loaded, reads
          the current page URL and hash, and has no opt-out of its own.
        </p>
        <p className="mb-3">Your choice applies to future page loads.</p>
        <div className="flex gap-2">
          <button type="button" onClick={handleAllow}>
            Allow
          </button>
          <button type="button" onClick={handleDecline}>
            Decline
          </button>
        </div>
      </div>
    );
  }

  if (optIn === "allow") {
    const handleWithdraw = () => {
      writeDriveOptIn("decline", window.localStorage);
      setOptIn("decline");
      // Revoke immediately: removing the script element would not
      // stop already-running code, so hard-reload the document.
      window.location.reload();
    };
    return (
      <div className="mx-4 my-2 rounded-2xl bg-surface-container-low p-4 text-on-surface">
        <button type="button" onClick={handleWithdraw}>
          Withdraw Travelpayouts Drive
        </button>
      </div>
    );
  }

  // Declined: offer a route to change the decision.
  const handleReset = () => {
    removeDriveOptIn(window.localStorage);
    setOptIn(null);
  };
  return (
    <div className="mx-4 my-2 rounded-2xl bg-surface-container-low p-4 text-on-surface">
      <button type="button" onClick={handleReset}>
        Change my decision
      </button>
    </div>
  );
}
