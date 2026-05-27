// The 5-step onboarding modal was retired in favor of the /welcome page,
// which now handles the entire onboarding-+-sign-up flow in one place.
//
// COMPLETED_KEY stays because useProfile.ts and ProfileClient.tsx still write
// it ("the user has finished onboarding on this device") as a guard against
// re-prompting from any future soft-CTA flow. It is no longer read by any
// gating logic in this file — there is no gating logic in this file anymore.

export const COMPLETED_KEY = "onboardingCompleted";
