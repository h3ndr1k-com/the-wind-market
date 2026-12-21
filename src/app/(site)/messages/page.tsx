import type { Metadata } from "next";
import { MessagesClient } from "./MessagesClient";

export const metadata: Metadata = {
  title: "Messages",
  description: "Your conversations with other riders.",
};

export default function MessagesPage() {
  return <MessagesClient />;
}
