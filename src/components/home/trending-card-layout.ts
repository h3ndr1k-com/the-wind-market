/** Shared sizing — six equal cards fill the row on lg+, ~2 visible on mobile. */
export const TRENDING_CARD_WIDTH_CLASS =
  "shrink-0 w-[148px] sm:w-[168px] lg:basis-[calc((100%-5*0.75rem)/6)] lg:w-[calc((100%-5*0.75rem)/6)] lg:min-w-0 lg:max-w-none";

/** Photo band — tall enough that the spot image dominates the card. */
export const TRENDING_CARD_PHOTO_HEIGHT_PX = 156;
export const TRENDING_CARD_PHOTO_HEIGHT_CLASS = "h-[156px]";

/**
 * Card height is a floor, not a cap. Body text scales with the card width
 * (container-query clamp) and some cards carry extra lines ("+ 5 more spots"),
 * so a fixed height let the body push the CTAs down and clip them. Cards grow
 * to fit their content, the row (items-stretch) gives every card the tallest
 * card's height, and the action row's margin-top:auto pins the CTAs to the
 * bottom edge of every card.
 */
export const TRENDING_CARD_MIN_HEIGHT_PX = 340;
export const TRENDING_CARD_MIN_HEIGHT_CLASS = "min-h-[340px]";

export const TRENDING_CARD_SKELETON_CLASS = `${TRENDING_CARD_WIDTH_CLASS} h-[340px]`;

/** Scroll one card + gap (used by carousel arrows). */
export const TRENDING_CARD_SCROLL_PX = 208 + 12;

export const TRENDING_ROW_MIN_HEIGHT_CLASS = TRENDING_CARD_MIN_HEIGHT_CLASS;
