import { Metadata } from "next";
import { WelcomeClient } from "./WelcomeClient";

export const metadata: Metadata = {
  title: "Create your profile — The Wind Market",
  description:
    "Set up your trip profile so we can show you the best wind for your money.",
};

export default function WelcomePage() {
  return <WelcomeClient />;
}
