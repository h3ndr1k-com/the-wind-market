export const FELLOW_KITER = "A Fellow Kiter";

/** First whitespace-delimited token, or "" if the string is blank. */
export function firstName(full: string): string {
  return full.trim().split(/\s+/).filter(Boolean)[0] ?? "";
}

function isUselessRequesterToken(token: string): boolean {
  if (!token) return true;
  if (token.length < 2) return true;
  const lower = token.toLowerCase();
  return lower === "rider" || lower === "a";
}

/**
 * Name used in message-request email subject/body.
 * Missing, blank, or a leftover "A" / "A rider" becomes the full phrase
 * "A Fellow Kiter" — never firstName()'d, so we don't render "A wants to chat".
 */
export function requesterLabel(full: string | null | undefined): string {
  const trimmed = (full ?? "").trim();
  if (!trimmed || trimmed === FELLOW_KITER) return FELLOW_KITER;
  const token = firstName(trimmed);
  if (isUselessRequesterToken(token)) return FELLOW_KITER;
  return token;
}
