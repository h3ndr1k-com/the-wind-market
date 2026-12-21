// Travelpayouts Drive loader gating.
//
// Drive (https://emrldco.com/NTMxNDY1.js?t=531465) is a third-party tracker:
// per https://support.travelpayouts.com/hc/en-us/articles/41850640397074-Drive-privacy-and-security
//   - it starts tracking immediately once loaded,
//   - it reads window.location.hash and reports it (page_hash) to emrldco.com,
//   - it has no built-in opt-out.
// So the loader is only injected for eligible public documents, only after
// an explicit opt-in, and never when the URL hash (or query) carries Supabase
// auth tokens (invite/recovery links put access_token/refresh_token in the
// hash) or when a Supabase session cookie is present.

import { isPublicRoute, isAuthEntryRoute } from "./route-access";
import { hasSupabaseAuthCookie } from "./profile-cache";

export const DRIVE_SCRIPT_SRC = "https://emrldco.com/NTMxNDY1.js?t=531465";
export const DRIVE_OPT_IN_KEY = "kite_tp_drive";

export type DriveOptIn = "allow" | "decline";

export interface DriveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

// A document route is "eligible" when it is a public discovery/legal route
// (public prefixes) and not an auth entry route (login/welcome/auth).
export function isDriveEligiblePath(pathname: string): boolean {
  if (pathname.startsWith("/api/")) return false;
  return isPublicRoute(pathname) && !isAuthEntryRoute(pathname);
}

function hasAuthTokenParams(clean: string): boolean {
  try {
    const params = new URLSearchParams(clean);
    return params.has("access_token") || params.has("refresh_token");
  } catch {
    return /access_token|refresh_token/.test(clean);
  }
}

function stripUrlComponentMarker(value: string): string {
  return value.replace(/^[?#]/, "");
}

// Supabase implicit-flow invite/recovery links carry tokens in the URL
// hash (#access_token=…&refresh_token=…).
export function hasAuthTokenHash(hash: string | null | undefined): boolean {
  if (!hash) return false;
  const clean = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!clean) return false;
  return hasAuthTokenParams(stripUrlComponentMarker(clean));
}

// Some links put the tokens in the query string instead.
export function hasAuthTokenSearch(search: string | null | undefined): boolean {
  if (!search) return false;
  const clean = search.startsWith("?") ? search.slice(1) : search;
  if (!clean) return false;
  return hasAuthTokenParams(stripUrlComponentMarker(clean));
}

export function readDriveOptIn(storage: DriveStorage | null | undefined): DriveOptIn | null {
  if (!storage) return null;
  try {
    const value = storage.getItem(DRIVE_OPT_IN_KEY);
    if (value === "allow" || value === "decline") return value;
  } catch {}
  return null;
}

export function writeDriveOptIn(value: DriveOptIn, storage: DriveStorage | null | undefined): void {
  if (!storage) return;
  try {
    storage.setItem(DRIVE_OPT_IN_KEY, value);
  } catch {}
}

export function removeDriveOptIn(storage: DriveStorage | null | undefined): void {
  if (!storage) return;
  try {
    storage.removeItem(DRIVE_OPT_IN_KEY);
  } catch {}
}

// Signed-in detection: the Supabase browser client mirrors the session in
// sb-<ref>-auth-token cookies.
export function isSignedInDocument(): boolean {
  if (typeof document === "undefined") return false;
  return hasSupabaseAuthCookie(document.cookie);
}

export interface DriveLoadOptions {
  pathname: string;
  optIn: DriveOptIn | null;
  authHash: string | null | undefined;
  authSearch?: string | null | undefined;
}

// Whether the Drive script may be injected for this document: eligible
// route, no auth tokens in the hash or query, explicit opt-in ("allow"),
// and the visitor is not signed in.
export function isDriveLoadCandidate(opts: DriveLoadOptions): boolean {
  if (!isDriveEligiblePath(opts.pathname)) return false;
  if (hasAuthTokenHash(opts.authHash) || hasAuthTokenSearch(opts.authSearch ?? null)) return false;
  if (opts.optIn !== "allow") return false;
  if (isSignedInDocument()) return false;
  return true;
}

// Append the Drive script element to the document head, at most once.
export function injectDriveScript(): void {
  if (typeof document === "undefined") return;
  if (document.querySelector(`script[src="${DRIVE_SCRIPT_SRC}"]`)) return;
  const script = document.createElement("script");
  script.async = true;
  script.src = DRIVE_SCRIPT_SRC;
  document.head.appendChild(script);
}
