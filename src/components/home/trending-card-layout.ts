/** Shared sizing — six equal cards fill the row on lg+, ~2 visible on mobile. */
export const TRENDING_CARD_WIDTH_CLASS =
  "shrink-0 w-[148px] sm:w-[168px] lg:basis-[calc((100%-5*0.75rem)/6)] lg:w-[calc((100%-5*0.75rem)/6)] lg:min-w-0 lg:max-w-none";

/** Fixed card height — body slots + Check spot / Check flights CTAs. */
export const TRENDING_CARD_HEIGHT_CLASS = "h-[340px]";

export const TRENDING_CARD_SKELETON_CLASS = `${TRENDING_CARD_WIDTH_CLASS} ${TRENDING_CARD_HEIGHT_CLASS}`;

/** Scroll one card + gap (used by carousel arrows). */
export const TRENDING_CARD_SCROLL_PX = 208 + 12;

export const TRENDING_ROW_MIN_HEIGHT_CLASS = "min-h-[340px]";
