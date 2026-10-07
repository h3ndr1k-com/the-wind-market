/** Human-readable copy for message send failures shown in the thread UI. */
export function sendErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  if (msg === "rate_limited" || msg.includes("rate_limited")) {
    return "Slow down a little — try again in a minute.";
  }
  if (msg === "not_allowed" || msg.includes("not_allowed")) {
    return "You can't send here yet — the request must be accepted first.";
  }
  if (msg === "auth_unconfigured" || msg.includes("auth_unconfigured")) {
    return "Messaging isn't available right now (auth isn't configured).";
  }
  if (!msg || msg === "send_failed") {
    return "Couldn't send. Try again.";
  }
  return `Couldn't send (${msg}). Try again.`;
}

/** Human-readable copy for accept/decline failures. */
export function respondErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : "";
  if (msg.includes("rate_limited")) {
    return "Slow down a little — try again in a minute.";
  }
  if (msg.includes("auth_unconfigured")) {
    return "Messaging isn't available right now (auth isn't configured).";
  }
  if (msg.includes("not_allowed")) {
    return "You can't respond to this request.";
  }
  if (!msg || msg === "failed") {
    return "Couldn't update the request. Try again.";
  }
  return `Couldn't update the request (${msg}). Try again.`;
}
