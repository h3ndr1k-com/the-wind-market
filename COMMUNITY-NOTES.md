# Community — Structure & Plan

## What exists

### Frontend
- `src/app/community/page.tsx` — Server Component shell, exports metadata, renders `<CommunityClient />`
- `src/app/community/CommunityClient.tsx` — Client Component; owns tab state (feed | reviews | riders), renders TopNav, BottomNav, Footer, and the three tab views

### API routes
- `GET/POST/DELETE /api/community/trips` — Trips CRUD. GET supports `?recent=1`, `?spotId=`, `?userId=me`. POST creates trips, DELETE removes them. Auth-gated via Supabase session cookie.
- `GET/POST /api/community/reviews` — Reviews CRUD. GET supports `?recent=1`, `?spotId=`. POST creates reviews with full wind/water condition metadata.
- `POST/DELETE /api/community/reviews/[id]/vote` — Helpfulness voting. Unique per-user-per-review constraint in DB. Returns delta (+1/-1).

### Components (`src/components/community/`)
| File | Status | Notes |
|------|--------|-------|
| `community-hero.tsx` | Wired | Tab selector + title |
| `activity-feed.tsx` | Wired | Merges trips + reviews chronologically |
| `activity-card.tsx` | Wired | Renders a single trip or review item |
| `spot-reviews.tsx` | Wired | Reviews-only list view |
| `review-card.tsx` | Wired | Full review display with rating, wind, water |
| `user-profiles.tsx` | Wired | Rider grid; compact sidebar variant |
| `user-card.tsx` | Wired | Individual profile card |
| `user-avatar.tsx` | Wired | Avatar + initials fallback |
| `add-trip-button.tsx` | Wired | Modal/form to log a trip |
| `riders-here-soon.tsx` | Stub/placeholder | Used when no riders data loads |
| `star-rating.tsx` | Wired | Rating display |

### Database tables (inferred from API routes)
- `user_trips` — trips with spot_id, destination_id, date range, visibility, note
- `spot_reviews` — reviews with rating, visit_date, title, body, wind/water metadata, helpful_count, reported
- `review_votes` — join table enforcing one vote per user per review
- `public_profiles` — joined on most queries; display_name, avatar_url, skill_level, home_base, bio

### Data flow
1. `CommunityClient` sets active tab → renders `ActivityFeed` | `SpotReviews` | `UserProfiles`
2. Each component calls a hook (`useRecentTrips`, `useRecentReviews`) that fetches from the API routes
3. API routes query Supabase and join `public_profiles` for display data
4. Auth state from Supabase cookie determines whether write actions (trip/review creation, voting) are available

---

## What is wired vs. stubbed

**Fully wired:**
- Trip CRUD (create, list, delete)
- Review CRUD (create, list)
- Helpfulness voting
- Activity feed (merges both)
- Sign-in gate banner for anonymous users

**Stubbed / incomplete:**
- `riders-here-soon.tsx` — placeholder rendered when UserProfiles has no data; implies profile loading isn't fully connected or there's no seed data
- `UserProfiles` — component exists and renders, but depends on `public_profiles` being populated; no sample/seed data visible
- No pagination on the activity feed beyond the 20-item API limit
- No write-review UI surface visible in current components (the API route exists but no review form/modal found — only the trip add-button is present)
- No report/moderation flow for flagged reviews (the `reported` field exists in the schema, and the GET filters out reported reviews, but no UI to trigger reporting)
- No follower/following system (the `visibility: "followers"` trip option exists but followers aren't implemented)

---

## Proposed clean baseline structure

The community section is substantially built. What's missing is not architecture — it's three UI pieces:

**1. Write-review modal** (parallel to `add-trip-button.tsx`)
- A `<AddReviewButton>` component with a modal form
- Fields: spot search/select, rating (star picker), visit date, title, body, wind/water metadata (optional)
- POST to `/api/community/reviews`
- Should appear in the community hero or per-spot detail page

**2. Report review action** (lightweight)
- A "Report" button on `review-card.tsx`
- POST to a new `/api/community/reviews/[id]/report` route that sets `reported = true`
- No admin UI needed yet — just the flag

**3. Real rider profiles list**
- `UserProfiles` needs a real `/api/community/profiles` GET endpoint returning recent/active public profiles
- Currently there's no such route; the component presumably fetches from somewhere or shows the `riders-here-soon` placeholder

**Not recommended yet:** Followers/following system, DMs, notifications, moderation dashboard. The data model has hints toward these (visibility: "followers") but they should wait until the baseline three pieces above are stable and there are enough users to justify the complexity.
