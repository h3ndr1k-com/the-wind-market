/** Flatten Next.js `searchParams` for passing from Server Components to client islands. */
export function flattenPageSearchParams(
  raw: Record<string, string | string[] | undefined>,
): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") out[key] = value;
    else if (Array.isArray(value) && value[0]) out[key] = value[0];
  }
  return out;
}

export function pageSearchParam(
  flat: Record<string, string | undefined>,
  key: string,
): string | null {
  const v = flat[key];
  return v != null && v !== "" ? v : null;
}

export function toURLSearchParams(flat: Record<string, string | undefined>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(flat)) {
    if (value) params.set(key, value);
  }
  return params;
}
