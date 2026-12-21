"use client";

import { useEffect, useState } from "react";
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

export function TravelpayoutsDrive() {
  const pathname = usePathname();

  const [optIn, setOptIn] = useState<DriveOptIn | null>(null);
  const [decided, setDecided] = useState(false);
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
  }, [decided, optIn, pathname]);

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
        className="mx-4 mt-2 mb-24 rounded-2xl md:mb-4 bg-surface-container-low p-4 text-on-surface"
      >
        <p className="mb-2">
          The Wind Market may load Travelpayouts Drive, a third-party
          tracker. Drive starts tracking immediately once loaded, reads
          the current page URL and hash, and has no opt-out of its own.
        </p>
        <p className="mb-3">Your choice applies to future page loads.</p>
        <div className="flex gap-4">
          <button type="button" className="min-h-11 px-2 text-primary underline" onClick={handleAllow}>
            Allow
          </button>
          <button type="button" className="min-h-11 px-2 text-primary underline" onClick={handleDecline}>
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
      <div className="mx-4 mt-2 mb-24 rounded-2xl md:mb-4 bg-surface-container-low p-4 text-on-surface">
        <button type="button" className="min-h-11 px-2 text-primary underline" onClick={handleWithdraw}>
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
    <div className="mx-4 mt-2 mb-24 rounded-2xl md:mb-4 bg-surface-container-low p-4 text-on-surface">
      <button type="button" className="min-h-11 px-2 text-primary underline" onClick={handleReset}>
        Change my decision
      </button>
    </div>
  );
}
