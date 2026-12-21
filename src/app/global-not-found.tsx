import DocumentLayout, { metadata as siteMetadata } from "./document-layout";
import NotFound from "./(site)/not-found";

export const metadata = { ...siteMetadata, title: "Page not found" };

export default function GlobalNotFound() {
  return (
    <DocumentLayout>
      <NotFound />
    </DocumentLayout>
  );
}
