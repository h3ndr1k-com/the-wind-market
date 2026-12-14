import type { SkillLevel } from "@/types";

const SKILL_ORDER: readonly SkillLevel[] = ["beginner", "intermediate", "advanced"];
const SKILL_NAME: Record<SkillLevel, string> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
};

/**
 * Compact label for every skill level a spot supports, in canonical order.
 * Contiguous ranges use an en dash ("Beginner–Intermediate"); a gap uses "&"
 * ("Beginner & Advanced") so the card never implies a level the spot lacks.
 * Returns "" when the spot lists no level.
 */
export function formatSkillRange(skillLevels: readonly SkillLevel[]): string {
  const idx = SKILL_ORDER.map((level, i) => (skillLevels.includes(level) ? i : -1)).filter(
    (i) => i >= 0,
  );
  if (idx.length === 0) return "";
  if (idx.length === SKILL_ORDER.length) return "All levels";
  const names = idx.map((i) => SKILL_NAME[SKILL_ORDER[i]]);
  if (names.length === 1) return names[0];
  const contiguous = idx[idx.length - 1] - idx[0] === idx.length - 1;
  return contiguous ? `${names[0]}–${names[names.length - 1]}` : names.join(" & ");
}

/** Same palette as before: beginner-friendly = primary, advanced only = tertiary. */
export function skillRangeTone(skillLevels: readonly SkillLevel[]): string {
  if (skillLevels.includes("beginner")) return "text-primary";
  if (skillLevels.includes("intermediate")) return "text-primary-fixed-dim";
  return "text-tertiary";
}
