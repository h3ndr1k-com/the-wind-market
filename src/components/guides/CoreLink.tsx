import type { ReactNode } from "react";
import type { AnchorHTMLAttributes } from "react";
import { CORE_SECTIONS, coreUrl, type CoreSection } from "@/lib/partner-links";

/** Partner link to Core Kites. Use in MDX: <CoreLink to="kites">Core kites</CoreLink> */
export function CoreLink({ to = "home", children }: { to?: CoreSection; children: ReactNode }) {
  return (
    <a href={coreUrl(to)} target="_blank" rel="sponsored noopener noreferrer" data-partner="core">
      {children}
    </a>
  );
}

/** One-line disclosure for posts that link to Core. */
export function PartnerNote() {
  return (
    <p className="text-sm italic text-on-surface-variant">
      Core Kites is a partner of The Wind Market. Links to Core open their Canadian store.
    </p>
  );
}

const CORE_PREFIX = "core:";

/**
 * Markdown link handler for posts. `[Core kites](core:kites)` becomes a partner
 * link, so posts never hard-code store URLs. An unknown section fails the
 * render instead of shipping a broken link.
 */
export function MdxLink({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  if (href?.startsWith(CORE_PREFIX)) {
    const section = href.slice(CORE_PREFIX.length);
    if (!Object.hasOwn(CORE_SECTIONS, section)) {
      throw new Error(`Unknown Core link section "${section}". Add it to CORE_SECTIONS in src/lib/partner-links.ts.`);
    }
    return <CoreLink to={section as CoreSection}>{children}</CoreLink>;
  }
  return (
    <a href={href} {...rest}>
      {children}
    </a>
  );
}
