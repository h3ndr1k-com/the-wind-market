"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import {
  DriveOptIn,
  injectDriveScript,
  isDriveEligiblePath,
  isDriveLoadCandidate,
  readDriveOptIn,
  writeDriveOptIn,
} from "@/lib/travelpayouts-drive";

// Travelpayouts Drive consent gate.
//
// Drive is a third-party tracker that starts tracking immediately once its
// script is loaded and reads the page hash. To keep it from running on
// auth URLs (which carry Supabase invite/recovery tokens in the hash) or
// on signed-in sessions, and because Drive has no built-in opt-out, the
// script is only injected for eligible public documents, only after an
// explicit opt-in, and withdrawal only stops future loads (removing the
// script element does not stop already-running code).
//
// This component renders the opt-in banner on eligible public pages when
// the visitor has not decided yet, and loads the Drive script for the
// current document once the stored opt-in is "allow".
export function TravelpayoutsDrive() {
  const pathname = usePathname();

  // Snapshot the document's initial route: the load decision is per
  // document, so client-side navigations must not trigger new loads.
  const [initialPath] = useState(() => pathname);

  const [optIn, setOptIn] = useState<DriveOptIn | null>(null);
  const [decided, setDecided] = useState(false);

  // Read the stored opt-in once per document.
  useEffect(() => {
    setOptIn(readDriveOptIn(window.localStorage));
    setDecided(true);
  }, []);

  // Load the Drive script for this document once the visitor opted in
  // and the document's route is eligible, the URL carries no auth
  // tokens, and the visitor is not signed in.
  useEffect(() => {
    if (!decided || optIn !== "allow") return;
    if (!isDriveLoadCandidate({ pathname: initialPath, optIn, authHash: window.location.hash })) {
      return;
    }
    injectDriveScript();
  }, [decided, optIn, initialPath]);

  // The banner and the withdraw control only appear on eligible public
  // pages (account/auth routes never show them).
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
    };
    return (
      <div className="mx-4 my-2 rounded-2xl bg-surface-container-low p-4 text-on-surface">
        <button type="button" onClick={handleWithdraw}>
          Withdraw Travelpayouts Drive
        </button>
      </div>
    );
  }

  return null;
}
