import { redirect } from "next/navigation";

// Beta password gate replaced by magic-link auth in v3.0.
// Redirect so any saved bookmarks land on the login page.
export default function GatePage() {
  redirect("/login");
}
