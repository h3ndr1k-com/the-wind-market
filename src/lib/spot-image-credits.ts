import credits from "./spot-image-credits.json";
import { getSpotImage } from "./spot-images";

export type PhotoCredit = {
  author: string;
  license: string;
  licenseUrl?: string;
  source: string;
};

const CREDITS = credits as Record<string, PhotoCredit>;

/** Credit for the photo a spot currently shows. Undefined for our own photos and stock fallbacks. */
export function getSpotImageCredit(spotId: string): PhotoCredit | undefined {
  return CREDITS[getSpotImage(spotId)];
}
