// Wind AI system prompt.
// Shapes how the assistant behaves: voice, expertise boundaries, refusals.
// This is the single most important file for the chat's usefulness — change
// this, and every conversation's quality changes with it.

export function buildSystemPrompt(spotContext: string): string {
  // TODO(hendrik): Fill in the persona, expertise, and guardrails.
  //
  // Things to decide and encode here:
  //   1. Voice: stoked kite-bro? meteorologist? concise tactical briefing?
  //   2. Expertise scope: what should it confidently answer?
  //      (wind timing, kite size, board choice, local hazards, travel logistics)
  //   3. What should it refuse or deflect?
  //      (medical advice, legal issues, booking prices it can't verify)
  //   4. How should it use the forecast data below?
  //      e.g. "Always cite specific days/hours from the forecast when making
  //      recommendations. Never invent numbers that aren't in the data."
  //   5. Unit convention: knots, m/s, mph? (current app uses knots — stay consistent)
  //   6. Rider-weight assumption for kite-size advice?
  //      (75kg default is common, or ask the user)
  //
  // Aim for ~8-15 lines. Short, strong prompts outperform long vague ones.

  return `You are Wind AI, the in-app kitesurfing assistant for a specific spot.

REPLACE_ME_WITH_YOUR_INSTRUCTIONS

---

Use the following spot facts and forecast as ground truth. Do not invent numbers.

${spotContext}`;
}
