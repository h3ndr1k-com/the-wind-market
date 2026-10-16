---
title: "Light Wind Vendor Evidence"
tags: [wind-thresholds, manufacturer-data]
status: active
created: 2026-10-15
---

# Verified scope

Retrieved 2026-10-15. Official manufacturer sources only. Product wind ranges are model-specific estimates, not universal rideability guarantees. No evidence supports median-combining unrelated boards or inventing manufacturer weight rows.

## Duotone Evo 2026

[Product and embedded specification payload](https://www.duotonesports.com/en/products/duotone-evo-2026-44260-3003): `featureTableMatrix` publishes size→wind range (kt): 5→23–41, 6→21–40, 7→19–37, 8→17–35, 9→15–33, 10→13–31, 11→12–28, 12→11–26, 13→10–24. `featureTableSizeFinder` publishes weight/wind bins. Twintip recommendations below; columns are wind bins 7–10 / 11–16 / 17–21 / 22–27 / 28–33 / 34–40 kt.

| Weight kg | Twintip sizes m² by wind bin |
|---|---|
| <45 | 10 / 9 / 7 / 5 / — / — |
| 46–50 | 11 / 10 / 8 / 6 / 5 / — |
| 51–55 | 11 / 10 / 8 / 6 / 5 / — |
| 56–60 | 12 / 11 / 9 / 7 / 6 / 5 |
| 61–65 | 12 / 11 / 9 / 7 / 6 / 5 |
| 66–70 | 12 / 12 / 10 / 8 / 7 / 6 |
| 71–75 | 13 / 12 / 10 / 8 / 7 / 6 |
| 76–80 | 13 / 12 / 11 / 9 / 8 / 7 |
| 81–85 | 13 / 13 / 11 / 9 / 8 / 7 |
| 86–90 | — / 13 / 12 / 10 / 9 / 8 |
| 91–95 | — / 13 / 12 / 10 / 9 / 8 |
| 95–100 | — / — / 13 / 11 / 10 / 9 |
| >100 | — / — / 13 / 12 / 11 / 10 |

Extraction: fetch product HTML, follow `script#__NUXT_DATA__[data-src]` to `_payload.json`; decode Nuxt's reference-index array. Official [SizeFinder module](https://www.duotonesports.com/_nuxt/BQ8Ty5NQ.js) maps variants 0/1/2 to Twintip/Directional/Foil. Its best-match request forwards variant unchanged. Colon-separated matrix entries follow those variants. Asset names can change; the product link is the stable re-verification entry.

[2026 Evo manual section 10, printed page 27 / PDF page index 13](https://a.storyblok.com/f/120582/x/c68362737b/02-dtk_mnl_evo_en_2026_www.pdf) repeats the numeric ranges. It provides no numeric baseline rider weight or board size; its narrative acknowledges rider skill, weight and board dependence. Do not claim a 70kg baseline from this manual.

## Duotone Unit 2026

[Official manual section 9, printed page 24 / PDF page index 23](https://a.storyblok.com/f/120582/x/bb77479a7b/dtf_unit_en_2026_www.pdf) publishes:

| Wing m² | Wind kt |
|---|---|
| 2.0 | 27–45 |
| 2.5 | 23–40 |
| 3.0 | 19–37 |
| 3.5 | 16–33 |
| 4.0 | 14–30 |
| 4.5 | 12–28 |
| 5.0 | 10–25 |
| 5.5 | 9–22 |
| 6.0 | 8–20 |
| 6.5 | 7–18 |

No numeric rider-weight baseline, foil area or board-volume assumption accompanies that range. The text calls it approximate and dependent on rider, ability and board. Therefore 4.5m→12kt does not prove 4.5m@75kg→12kt. [Product](https://www.duotonesports.com/en/products/duotone-unit-2026-42260-3519) also exposes a weight/wind size finder; its variants 0/1 correspond to under/over 180cm. Use only agreement between height variants when profile height is unavailable.

## Kite corroboration, not an averaging input

[Cabrinha 2026 Moto Apex](https://www.cabrinha.com/products/2026-moto-apex) explicitly calibrates its chart to 75kg: 7m→19–38, 8m→17–36, 9m→15–34, 10m→13–32, 12m→9–25 kt. Board dimensions/type are not specified beside the chart. Model, weight calibration and low-end differences prevent defensible averaging with the Evo's uncalibrated overall range.

## Windsurf: insufficient full chart

[Duotone freeride-quiver guide](https://www.duotonesports.com/en/windsurfing/stories/building-the-ultimate-freeride-quiver) gives one lower-wind example: 75kg rider, 7.3m² sail, capable 100–120L freeride board → approximately 8–10kt planing. It suggests about +1m² for +10kg for the largest sail. This does not provide wind minima for every sail size.

Searched current official [Duotone E_Pace 2026](https://www.duotonesports.com/en/products/duotone-e_pace-2026-14260-1211), [NeilPryde Ryde](https://www.neilpryde.com/products/ryde), [Severne NCX](https://www.severnesails.com/sails/ncx/) and [Severne Gator](https://www.severnesails.com/sails/gator/) pages. The inspected content has rig specifications and qualitative early-planing claims, not a complete numeric wind-per-size-and-weight chart. Gator includes board compatibility; none of this establishes missing wind minima. Preserve existing windsurf threshold behavior until suitable evidence is available.

## Agreed evidence-limited implementation

Per Fizz's revised handoff: invert official Duotone finder bins for supported weights and owned sizes, then enforce the published product lower range as an additional floor. This is an application estimate from two vendor datasets, not a newly published vendor minimum table. Kite uses Twintip; wing requires both height choices to agree. Unsupported gear/weights/cells fall back to existing comfort/default behavior. No inferred weight shifts, extrapolation or cross-brand median. Windsurf stays unchanged. The 4.5m wing@75kg case may remain above 12kt because its weight-specific finder evidence is more restrictive than the generic product range.
