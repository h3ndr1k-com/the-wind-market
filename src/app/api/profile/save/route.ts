import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createServiceClient } from "@/lib/supabase/server";
import { sanitizeProfileSaveBody } from "@/lib/profile-save";
import { logServerError } from "@/lib/api-errors";
import { matchesDeclaredImageMime } from "@/lib/image-magic";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

// Server-side backstop on avatar size. The client cropper already re-encodes
// every avatar to a 256×256 JPEG (~20–40KB), so a legitimate upload is far
// under this. This cap only blocks a crafted request that bypasses the cropper
// and POSTs a large data: URL straight to this route — bounding how much we
// base64-decode into memory. 256KB = ~6× the normal cropper output, still
// comfortably under the avatars bucket's 512KB storage limit.
const MAX_AVATAR_BYTES = 256 * 1024;

// Upserts the authenticated user's profile. Same architecture as
// /api/profile/load — cookies validate the user, service role does the write.
//
// SECURITY: identity columns come only from the session. Writable fields are
// explicitly allowlisted and size-checked — never spread client JSON.
export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll() {},
      },
    },
  );

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (!user || authError) {
    return NextResponse.json({ error: "not_authenticated" }, {
      status: 401,
      headers: { "Cache-Control": "private, no-store, must-revalidate", Vary: "Cookie" },
    });
  }

  const service = createServiceClient();

  const sanitized = sanitizeProfileSaveBody(body, {
    id: user.id,
    email: user.email,
  });
  if (!sanitized.ok) {
    return NextResponse.json({ error: sanitized.error }, {
      status: sanitized.status,
      headers: { "Cache-Control": "private, no-store, must-revalidate", Vary: "Cookie" },
    });
  }

  // Avatar: the client sends a data: URL as `avatar_data_url` (profileToRow
  // strips data: URLs from avatar_url). Upload it to Storage with the service
  // role — the browser client couldn't, which is why avatars never persisted.
  // On success we set avatar_url to the public URL; on failure we leave it out
  // of the row so an existing avatar isn't wiped.
  const avatarDataUrl = sanitized.avatarDataUrl;
  let uploadedAvatarUrl: string | null = null;
  if (avatarDataUrl && avatarDataUrl.startsWith("data:image/")) {
    try {
      const [header, b64] = avatarDataUrl.split(",");
      // Size check on the base64 string BEFORE decoding, so an oversized
      // payload never gets buffered into memory. Decoded bytes ≈ b64 chars ×
      // 3/4. Over the cap → skip the avatar (leaving the row's avatar_url
      // unset so an existing avatar isn't wiped) but still save the rest of
      // the profile.
      const approxBytes = Math.floor((b64?.length ?? 0) * 0.75);
      if (approxBytes > MAX_AVATAR_BYTES) {
        console.error(`[api/profile/save] avatar rejected: ~${approxBytes}B > ${MAX_AVATAR_BYTES}B cap`);
        throw new Error("avatar_too_large");
      }
      // Strict MIME allowlist. The cropper outputs JPEG; PNG/WebP are accepted
      // too. Everything else is rejected — notably image/svg+xml, which can
      // carry script and would be an XSS vector if served from our domain.
      // The extension is derived from the validated MIME, never trusted from
      // the client-supplied header.
      const EXT_BY_MIME: Record<string, string> = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
      };
      const mime = header.match(/data:(.*?);/)?.[1]?.toLowerCase() ?? "";
      const ext = EXT_BY_MIME[mime];
      if (!ext) {
        console.error(`[api/profile/save] avatar rejected: unsupported type ${mime || "unknown"}`);
        throw new Error("avatar_unsupported_type");
      }
      const buffer = Buffer.from(b64, "base64");
      // Header MIME alone is forgeable — require magic bytes to match.
      if (!matchesDeclaredImageMime(buffer, mime)) {
        console.error(`[api/profile/save] avatar rejected: magic mismatch for ${mime}`);
        throw new Error("avatar_magic_mismatch");
      }
      const path = `${user.id}/avatar.${ext}`;
      const { error: upErr } = await service.storage
        .from("avatars")
        .upload(path, buffer, { upsert: true, contentType: mime });
      if (upErr) {
        console.error(`[api/profile/save] avatar upload failed: ${upErr.message}`);
      } else {
        const { data: { publicUrl } } = service.storage.from("avatars").getPublicUrl(path);
        uploadedAvatarUrl = `${publicUrl}?t=${Date.now()}`;
      }
    } catch (e) {
      console.error(`[api/profile/save] avatar decode/upload exception: ${e instanceof Error ? e.message : "unknown"}`);
    }
  }

  const row: Record<string, unknown> = { ...sanitized.row };
  if (uploadedAvatarUrl) row.avatar_url = uploadedAvatarUrl;

  const { data, error } = await service
    .from("profiles")
    .upsert(row, { onConflict: "user_id" })
    .select()
    .single();

  if (error) {
    console.error(`[api/profile/save] db error: ${error.message}`, error);
    return NextResponse.json({ error: logServerError("profile/save", error) }, {
      status: 500,
      headers: { "Cache-Control": "private, no-store, must-revalidate", Vary: "Cookie" },
    });
  }

  return NextResponse.json({ profile: data }, {
    headers: { "Cache-Control": "private, no-store, must-revalidate", Vary: "Cookie" },
  });
}
