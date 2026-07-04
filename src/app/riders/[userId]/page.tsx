import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { createServerClient } from "@/lib/supabase/server";
import { RiderProfileClient } from "./RiderProfileClient";

export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getPublicProfile(userId: string) {
  if (!UUID_RE.test(userId)) return null;
  const supabase = createServerClient();
  const { data } = await supabase
    .from("public_profiles")
    .select("user_id, display_name, home_base, bio")
    .eq("user_id", userId)
    .maybeSingle();
  return data;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ userId: string }>;
}): Promise<Metadata> {
  const { userId } = await params;
  const profile = await getPublicProfile(userId);
  if (!profile) return {};
  const title = `${profile.display_name} — Rider Profile`;
  const description =
    profile.bio ??
    `${profile.display_name}'s kite trips and spot reviews on The Wind Market.`;
  return {
    title,
    description,
    alternates: { canonical: `/riders/${userId}` },
  };
}

export default async function RiderPage({
  params,
}: {
  params: Promise<{ userId: string }>;
}) {
  const { userId } = await params;
  const profile = await getPublicProfile(userId);
  if (!profile) notFound();

  return <RiderProfileClient userId={userId} />;
}
