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

  it("permanently skips eye-reviewed wrong Commons files by title and URL", () => {
    const cases = [
      {
        title: "File:Zinemakopa Barren Elgoibar 01.jpg",
        url: "https://upload.wikimedia.org/wikipedia/commons/f/fd/Zinemakopa_Barren_Elgoibar_01.jpg",
      },
      {
        title: "File:GB Virgin Islands.png",
        url: "https://upload.wikimedia.org/wikipedia/commons/b/be/GB_Virgin_Islands.png",
      },
      {
        title: "File:Hotel Riu 1 (Sal, Cabo Verde).JPG",
        url: "https://upload.wikimedia.org/wikipedia/commons/9/94/Hotel_Riu_1_%28Sal%2C_Cabo_Verde%29.JPG",
      },
      {
        title: "File:Itoshima in Fukuoka Prefecture.png",
        url: "https://upload.wikimedia.org/wikipedia/commons/3/3a/Itoshima_in_Fukuoka_Prefecture.png",
      },
      {
        title: "File:Takapuna Grammar School.jpg",
        url: "https://upload.wikimedia.org/wikipedia/commons/e/eb/Takapuna_Grammar_School.jpg",
      },
    ];
    for (const row of cases) {
      expect(isPermanentlySkipped(row), row.title).toBe(true);
      expect(isRealPhotoTitle(row.title), row.title).toBe(false);
    }
    expect(
      isPermanentlySkipped({
        url: "https://lh3.googleusercontent.com/p/AF1QipM1r-0HHBdXCQLYP9GgJR6IzMpzYCyfW9P_NOpO=w1920-h1080-k-no",
      }),
    ).toBe(true);
    expect(
      isPermanentlySkipped({
        title: "File:Seacliff Beach.jpg",
        url: "https://upload.wikimedia.org/wikipedia/commons/3/33/Seacliff_Beach.jpg",
      }),
    ).toBe(false);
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
