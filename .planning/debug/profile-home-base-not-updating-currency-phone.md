---
status: awaiting_human_verify
trigger: "On the /profile page, typing or selecting a home base city/country does NOT update the Currency 'Auto' label and does NOT update the Phone country-code picker"
created: 2026-05-15T00:00:00Z
updated: 2026-05-15T00:01:00Z
---

## Current Focus

hypothesis: CONFIRMED — two root causes found. (1) WelcomeClient writes preferences.currency = the select's value (default "USD") on onboarding submit, permanently locking the preference tier and short-circuiting the home-base tier. (2) The code fixes are not deployed — all 6 files modified but NOT committed, so thewindmarket.com is still running the old code.
test: N/A — both causes directly observed in code and git status.
expecting: Fix WelcomeClient to omit currency from the submitted preferences (or write null when user didn't explicitly change it), then deploy.
next_action: Fix WelcomeClient.tsx + commit + deploy

## Symptoms

expected: When user types "Sydney, Australia" in Home base field on /profile, Currency Auto label switches to "Auto · AUD (from home base)" and Phone picker switches to +61
actual: Currency Auto label stays "Auto · USD" and Phone stays at +1 regardless of home base value
errors: None reported
reproduction: Open thewindmarket.com incognito → navigate to /profile → type "Sydney, Australia" in home base → observe currency and phone unchanged
started: Likely never worked. Previous fix attempt in same session did not resolve.

## Eliminated

- hypothesis: Cross-instance stale state (useCurrency and ProfilePreferences reading different useProfile instances)
  evidence: useProfile now broadcasts PROFILE_CHANGE_EVENT on every setProfile write; sibling instances re-read localStorage on that event. This wiring is in place and correct.
  timestamp: 2026-05-15

- hypothesis: profile.homeBase field not wired to the input
  evidence: profile-identity.tsx onChange handler at line 245 calls onChange({ homeBase: e.target.value }) on every keystroke. pickCity() also calls onChange({ homeBase: ... }) on autocomplete select.
  timestamp: 2026-05-15

## Evidence

- timestamp: 2026-05-15
  checked: git status
  found: All 6 modified files (profile-identity.tsx, profile-preferences.tsx, useCurrency.ts, useProfile.ts, airports.ts, phone-countries.ts) are locally modified but NOT committed. Changes have NOT been deployed to thewindmarket.com.
  implication: The user is testing the old code on the live site. The phone/currency wiring from the recent fix session is invisible to them.

- timestamp: 2026-05-15
  checked: WelcomeClient.tsx lines 29, 76-96
  found: const [currency, setCurrency] = useState("USD"). On onboarding submit (onSubmit), writes preferences: { ...prev.preferences, currency } where currency is this local state. Any user who completed onboarding gets preferences.currency = "USD" (or whatever they chose on the welcome screen) permanently written to localStorage.
  implication: useCurrency tier 1 (explicit) fires immediately with "USD", short-circuiting home/locale/airport tiers entirely. The fix in useCurrency (tier 2 home base) is unreachable for any user who went through /welcome.

- timestamp: 2026-05-15
  checked: useCurrency.ts lines 51-59
  found: if (explicit) { return { currency: explicit, source: "preference", ... } } — where explicit = profile.preferences?.currency. "USD" is truthy, so it always returns here.
  implication: Tier 2 home base logic (lines 61-90) is dead code for any user with a welcome-flow profile.

- timestamp: 2026-05-15
  checked: profile-identity.tsx lines 89-101
  found: homeDial derived from profile.homeBase split, passed to splitPhone as fallbackDial. Memoized on [profile.homeBase] and [profile.phone] respectively. Wiring is correct.
  implication: Phone dial fix IS correct in code but won't work until deployed.

## Resolution

root_cause: |
  Two independent causes:
  1. WelcomeClient.tsx onSubmit writes preferences.currency = the local currency state (default "USD") to localStorage. This locks useCurrency at tier 1 (explicit preference) and prevents the home-base tier from ever running.
  2. None of the 6 files containing the fix have been committed or deployed. The user is testing on thewindmarket.com which still runs the pre-fix code.

fix:
verification:
files_changed: []
