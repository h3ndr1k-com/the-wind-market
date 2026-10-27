import { describe, expect, it } from "vitest";
import {
  isPermanentlySkipped,
  isRealPhotoTitle,
  isRelevant,
  landscapeScore,
} from "./spot-image-fetch-filters.mjs";

const APELDAL = {
  id: "sweden-apeldalsviken",
  name: "Apelviken",
  country: "Sweden",
};

const TBC_TITLE = "File:MR2 1126 TBC sjuka barn badar i Lilla Apelviken.jpg";
const TBC_URL =
  "https://upload.wikimedia.org/wikipedia/commons/3/3e/MR2_1126_TBC_sjuka_barn_badar_i_Lilla_Apelviken.jpg";

describe("spot image fetch filters", () => {
  it("permanently skips the Apeldalsviken TBC Commons file by title and URL", () => {
    expect(isPermanentlySkipped({ title: TBC_TITLE, url: TBC_URL })).toBe(true);
    expect(isRealPhotoTitle(TBC_TITLE)).toBe(false);
    expect(isRelevant(APELDAL, TBC_TITLE)).toBe(false);
  });

  it("rejects medical / children / hospital titles", () => {
    for (const title of [
      "File:Children bathing at hospital beach.jpg",
      "File:TBC sanatorium patients.jpg",
      "File:Medical clinic in Varberg.jpg",
    ]) {
      expect(isRealPhotoTitle(title), title).toBe(false);
    }
  });

  it("prefers coast/place titles over rider close-ups", () => {
    expect(landscapeScore("File:Apelviken beach coastline aerial.jpg")).toBeGreaterThan(
      landscapeScore("File:Surfer GoPro close-up selfie.jpg"),
    );
  });

  it("does not accept bare country matches without landscape context", () => {
    expect(isRelevant(APELDAL, "File:Sweden parliament building.jpg")).toBe(false);
    expect(isRelevant(APELDAL, "File:Apelviken beach Sweden coastline.jpg")).toBe(true);
  });
});
