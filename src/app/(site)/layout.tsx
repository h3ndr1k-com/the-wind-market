import DocumentLayout, { metadata as siteMetadata } from "../document-layout";

export const metadata = siteMetadata;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <DocumentLayout>{children}</DocumentLayout>;
}
