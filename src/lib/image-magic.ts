// Sniff the first bytes of a decoded image buffer so we do not trust the
// client-supplied data: MIME alone when uploading avatars.

export type AllowedImageMime = "image/jpeg" | "image/png" | "image/webp";

export function sniffImageMime(buffer: Buffer): AllowedImageMime | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

/** True when the declared MIME matches the buffer's magic bytes. */
export function matchesDeclaredImageMime(
  buffer: Buffer,
  declaredMime: string,
): boolean {
  const sniffed = sniffImageMime(buffer);
  return sniffed !== null && sniffed === declaredMime;
}
