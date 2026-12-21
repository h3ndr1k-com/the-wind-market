import type { Metadata } from "next";
import { UpdatePasswordClient } from "./UpdatePasswordClient";

export const metadata: Metadata = {
  title: "Set new password",
  robots: { index: false, follow: true },
};

export default function UpdatePasswordPage() {
  return <UpdatePasswordClient />;
}
