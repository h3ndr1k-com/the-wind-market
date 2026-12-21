import { redirect } from "next/navigation";

// /auth has no index page of its own. Without this, Vercel serves a public
// "Files within /auth/" listing of the callback/confirm/reset-password
// serverless functions (including .rsc / .segments). Auth child routes still
// work; the folder listing must not be public.
export default function AuthIndexPage() {
  redirect("/login");
}
