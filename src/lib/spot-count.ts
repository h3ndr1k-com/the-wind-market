import { KITE_SPOTS } from "@/lib/spots-data";

/**
 * Marketing copy count ("700+"), rounded down to the nearest 50 so the copy
 * stays true as spots are added without changing on every catalog edit.
 */
export function spotCountLabel(count: number = KITE_SPOTS.length): string {
  return `${Math.max(50, Math.floor(count / 50) * 50)}+`;
}
