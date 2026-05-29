---
slug: profile-bounce-no-save
status: testing-fix
trigger: After fresh signup, profile data doesn't save to Supabase, save shows no confirmation, profile icon freezes, banner click bounces to sign-in card
created: 2026-05-28T00:30:00Z
updated: 2026-05-28T16:48:00Z
---

# profile-bounce-no-save

## Symptoms

**Expected behavior**
After fresh signup via /welcome:
- /profile shows the editable form
- Save shows "Your profile has been saved to your account" notice
- Data lands in `public.profiles` row
- Subsequent navigation keeps the user on the editable form

**Actual behavior (post b14098e singleton fix)**
- Hendrik clears cookies/cache, hard refresh
- Goes to login (gets asked to sign in)
- Signs in successfully (auth.users.last_sign_in_at advances, new auth.sessions row created)
- Sees "Complete profile" banner on /
- Clicks banner → /profile renders "Sign in to see your profile" card (still)
- Reproduced in both Arc browser AND Incognito

## Evidence — production logs at the latest reproduction

**auth.users** — Hendrik exists, last_sign_in_at = 2026-05-28 16:30:08

**auth.sessions** — 3 rows for him:
- Session 1: created 00:28:34, refreshed_at 16:27:19 (this morning's signup)
- Session 2: created 16:28:04, refreshed_at null (signin retry 1)
- Session 3: created 16:30:08, refreshed_at null (signin retry 2)

→ Sessions 2 and 3 were NEVER refreshed. The browser had cookies but never used them for any subsequent authenticated request that triggered a refresh.

**public.profiles** — 0 rows still. Same as before the singleton fix.

**Vercel runtime logs (dpl_6GwEFztgbRUg4pKmEtF5Pb6CWijU = b14098e singleton fix)**:
- /api/auth/signin: 200 at 16:28:03 AND 16:30:07 — both succeeded
- /api/auth/me: returned `user=null` at 16:30:03, 16:27:37, 16:18:48 — EVERY call returned null
- /profile: 200 at 16:30:11-13 (page loaded after signin 2)
- edge-middleware /login → 307 redirect at 16:30:22 — **MIDDLEWARE saw him as authenticated and bounced him off /login**

## The contradiction that diagnosed it

**Middleware** (Edge runtime) sees user via cookies → redirects /login → /
**/api/auth/me** (Node lambda) sees user=null with the same cookies

Both use `createServerClient` from `@supabase/ssr` and `getUser()` to validate the JWT. The ONLY difference:
- Middleware: `request.cookies.getAll()` directly from NextRequest
- /api/auth/me: `cookies()` from next/headers via `createSessionClient`

The `cookies()` abstraction is the only meaningful difference between two code paths that should produce identical results.

## Fix applied (commit 7baa946, deploying as dpl_CMjBEddmyYBVmzgsFrbzKBQmkcaq)

Switch /api/auth/me to read `request.cookies.getAll()` directly — same pattern as middleware. Also log the cookie names received so the next test shows definitively whether the auth chunks arrive at the route handler.

```ts
// New /api/auth/me approach (mirrors middleware exactly):
export async function GET(request: NextRequest) {
  const supabase = createServerClient(URL, KEY, {
    cookies: {
      getAll() { return request.cookies.getAll(); },
      setAll(cookies) { pendingCookies.push(...cookies); },
    },
  });
  const { data: { user } } = await supabase.auth.getUser();
  console.log(`[api/auth/me] cookies=[${cookieNames}] user=${user?.id} ...`);
  // returns user + tokens + forwards any refreshed cookies on response
}
```

## Eliminated

- ~~Old user/session was the blocker~~ — wiped user, signed up fresh, same bug
- ~~Stale JS chunks~~ — confirmed served bundle contains the new code
- ~~Turbopack/webpack config break~~ — fixed in ef074e0, builds pass
- ~~TS compile error~~ — fixed in 0a53470
- ~~Card flashing during auth-resolution race~~ — authLoading gate in 4c57d0e
- ~~Per-hook supabase client instances~~ — singleton in b14098e
- ~~Browser-side setSession timeout~~ — not the issue per session data above

## Current Focus

**hypothesis**: Next 16 + Turbopack + serverless Node lambdas have a quirk where `cookies()` from next/headers returns an empty/different cookie set than `request.cookies.getAll()` on the same incoming request. Switching to request.cookies should restore the same behavior the middleware has.

**next_action**: After 7baa946 deploys, have Hendrik sign in again and click the banner. Then re-query Vercel logs for `[api/auth/me] cookies=[...]` to confirm what's received. Three possible outcomes:
1. `cookies=[sb-ztfchqfpohxbefqewwpi-auth-token.0,...] user=<id>` — bug fixed, /api/auth/me works
2. `cookies=[sb-ztfchqfpohxbefqewwpi-auth-token.0,...] user=null` — cookies arrive but JWT validation rejects them (look at err field)
3. `cookies=[]` or no auth cookie — browser isn't sending cookies to the route at all (Arc/CDN/SameSite issue)

Each outcome has a different next fix.

## Reference files

- `src/app/api/auth/me/route.ts` — modified to use request.cookies (7baa946)
- `src/middleware.ts` — reference implementation that works
- `src/lib/supabase/server.ts` — has the old createSessionClient (still used elsewhere, may need similar treatment)
- `src/lib/supabase/client.ts` — singleton pattern (b14098e)
- `src/hooks/useAuth.ts` — has /api/auth/me fallback
- `src/hooks/useProfile.ts` — has /api/auth/me fallback with setSession token replay
- `src/app/login/LoginClient.tsx` — calls setSession after /api/auth/signin (2s race)
- `src/app/welcome/WelcomeClient.tsx` — same pattern as LoginClient
- `src/app/profile/ProfileClient.tsx` — has authLoading gate

## Database constants

- project: `ztfchqfpohxbefqewwpi`
- team: `team_CVLQmOl6I59fOJUcHchLDIvZ`
- vercel project: `prj_SBX5nkHzyvu4VtqH0Vly3TMLGm2o`
- user under investigation: `hdky@pm.me` (id 6a8b959c-436a-4702-a058-1292a9381f8e)
