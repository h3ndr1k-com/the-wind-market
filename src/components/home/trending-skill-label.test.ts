import { describe, expect, it } from "vitest";
import { formatSkillRange, skillRangeTone } from "./trending-skill-label";

describe("formatSkillRange", () => {
  it("shows every level for a spot like Grace Bay instead of only the top one", () => {
    expect(formatSkillRange(["beginner", "intermediate", "advanced"])).toBe("All levels");
  });

  it("labels single levels with the same words as the spot page", () => {
    expect(formatSkillRange(["beginner"])).toBe("Beginner");
    expect(formatSkillRange(["intermediate"])).toBe("Intermediate");
    expect(formatSkillRange(["advanced"])).toBe("Advanced");
  });

  it("joins contiguous ranges with an en dash, in canonical order", () => {
    expect(formatSkillRange(["intermediate", "beginner"])).toBe("Beginner–Intermediate");
    expect(formatSkillRange(["advanced", "intermediate"])).toBe("Intermediate–Advanced");
  });

  it("does not imply intermediate for a non-contiguous set", () => {
    expect(formatSkillRange(["advanced", "beginner"])).toBe("Beginner & Advanced");
  });

  it("returns empty for no levels and ignores duplicates", () => {
    expect(formatSkillRange([])).toBe("");
    expect(formatSkillRange(["beginner", "beginner"])).toBe("Beginner");
  });
});

describe("skillRangeTone", () => {
  it("keeps the old colours: beginner-friendly primary, advanced-only tertiary", () => {
    expect(skillRangeTone(["beginner", "intermediate", "advanced"])).toBe("text-primary");
    expect(skillRangeTone(["intermediate", "advanced"])).toBe("text-primary-fixed-dim");
    expect(skillRangeTone(["advanced"])).toBe("text-tertiary");
  });
});
