# Blog visual style

Every post opens with a header image, and every teaching graphic uses the same look, so the blog feels like one publication.

## Style

- **Look:** clean, flat vector illustration. Soft gradients only, no photo textures, no 3D rendering.
- **Palette:** deep ocean blue sky, turquoise and teal water, warm sand, white surf. One coral kite as the accent.
- **Format:** 16:9, saved as JPG at 1600 px wide (about 150–200 KB).
- **Layout:** keep the left side and the upper sky calm, and put the subject in the right half. The blog list crops thumbnails toward the right (`object-[80%_50%]` in `PostList.tsx`), so a subject on the left gets cut.
- **Spot photos:** when a post recommends a place, add `<SpotCard id="…" />` under its heading. It pulls a real photo from `getSpotImage`. A test fails if the card would show the stock beach placeholder; fix that with a licensed photo in `MANUAL_OVERRIDES` then run `node scripts/fetch-image-credits.mjs` so it gets a credit line.
- **Never:** text, logos, brand names, watermarks, or real people's faces.

Reference image: `public/images/blog/headers/how-to-choose-kite-size.jpg`. Pass it as a style reference when generating new images.

## Folders

| Folder | Use | Name |
|---|---|---|
| `public/images/blog/headers/` | One header per post | `<post-slug>.jpg` |
| `public/images/blog/diagrams/` | Reusable teaching graphics (harness, kite sizes, wind window…) | `<topic>.jpg` or `.svg` |

Reuse a diagram across posts rather than making a new one for the same idea.

## Prompt template

> Clean flat vector illustration, 16:9, for a kitesurfing travel blog. Scene: **{what the post is about}**. Palette: deep ocean blue sky, turquoise and teal water, warm sand beach, one coral accent kite. Soft gradients, simple shapes, no text, no logos, calm open sky on the left. Match the style of the reference image.

## Wiring a new post

In the post's `frontmatter`:

```js
hero: "/images/blog/headers/<post-slug>.jpg",
heroAlt: "What the image shows, in one sentence",
category: "gear", // gear | locations | beginner | trip-planning
```

`src/lib/blog-content.test.ts` fails if the image file is missing or the category is unknown.

## Partner links

Write Core links as `[Core kites](core:kites)`. Sections live in `src/lib/partner-links.ts`; tracking parameters get added there once, for every post. Add `<PartnerNote />` at the end of any post that links to Core. The test enforces both.
