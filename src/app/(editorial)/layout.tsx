import DocumentLayout, { metadata as siteMetadata } from "../document-layout";
import { TravelpayoutsDrive } from "@/components/travelpayouts-drive";

export const metadata = siteMetadata;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <DocumentLayout footer={<TravelpayoutsDrive />}>{children}</DocumentLayout>;
}
