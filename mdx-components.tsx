import type { MDXComponents } from "mdx/types";
import { SpotCard } from "@/components/guides/SpotCard";
import { WindCalendar } from "@/components/guides/WindCalendar";
import { RelatedSpots } from "@/components/guides/RelatedSpots";
import { SeasonBadge } from "@/components/guides/SeasonBadge";
import { FlightCTA } from "@/components/guides/FlightCTA";
import { GuideMap } from "@/components/guides/GuideMap";
import { CoreLink, MdxLink, PartnerNote } from "@/components/guides/CoreLink";

export function useMDXComponents(components: MDXComponents): MDXComponents {
  return {
    ...components,
    SpotCard,
    WindCalendar,
    RelatedSpots,
    SeasonBadge,
    FlightCTA,
    GuideMap,
    CoreLink,
    PartnerNote,
    a: MdxLink,
  };
}
