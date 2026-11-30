// Server-only. Database and storage errors carry table, column and constraint
// names (and sometimes row values). Log them here and hand the client a
// stable code instead of the raw message.

export const SERVER_ERROR_CODE = "server_error" as const;

interface ErrorLike {
  message?: string | null;
  code?: string | null;
}

/**
 * Log an internal error under `scope` and return the opaque code to send in
 * the response body's `error` field.
 */
export function logServerError(
  scope: string,
  error: ErrorLike | null | undefined,
): typeof SERVER_ERROR_CODE {
  const code = error?.code ? ` code=${error.code}` : "";
  console.error(`[${scope}] server_error${code} msg=${error?.message ?? "unknown"}`);
  return SERVER_ERROR_CODE;
}
