# Spot duplicate audit (Hendrik fixes)

Scan date: 2026-10-27. Criteria: same `destinationId`, within 5 km with different ids, or alias-normalized display title collision.

## Merged in this PR

| Spots | Action | Root cause |
| --- | --- | --- |
| `iles-de-la-madeleine` + `canada-magdalen` | Removed `canada-magdalen`; canonical title **Îles-de-la-Madeleine**, **Cap-aux-Meules** as `closestCity` alias | Tier-A wave2 seed added a second catalog row on the same YGR hub (~4 km apart) with a different slug/name while the legacy spot already had `destinationId: ygr`. Deals dedupe by hub/display key could still show **Cap-aux-Meules** vs **Îles-de-la-Madeleine** as separate titles. |

## Same place, different destinationId (flagged, not merged)

| Display / area | Destination ids | Notes |
| --- | --- | --- |
| Guadeloupe | `ptp_0`, `ptp_1` | Intentional multi-cluster (Ste-Anne vs St-François). |
| Bol | `bwk`, `spu` | Brac vs Bol-on-Brac catalog split (~2 km). Needs product call. |
| Tarifa | `gib`, `xry` | Gibraltar hub vs Tarifa cluster overlap. |
| Cape Verde | `bvc`, `sid`, `vxe` | Multi-island nation; geo cluster already caps cards. |
| Maldives | `mle_0`, `mle_1`, `mle_2` | Atoll groups. |
| Fiji | `nan`, `suv` | Mamanuca/Nadi vs Suva; far apart geographically. |

## Within 5 km, different destinationId (flagged)

| Spot A | Spot B | Distance |
| --- | --- | --- |
| `brac-bol` | `croatia-bol-brac` | 2.0 km |
| `hom-ron-beach` | `malibu` | 3.1 km |
| `jinsan` | `sajuwan` | 3.3 km |

## Root cause (Madeleine duplicates)

Two KB rows shared one commercial hub (YGR) and nearly identical coordinates but different slugs (`cap-aux-meules-iles-de-la-madeleine` vs `magdalen-islands`) and display strings. Aggregation by `destinationId` was correct, yet the card title logic surfaced **Cap-aux-Meules** from `closestCity` while the tier-A row read **Îles de la Madeleine**, so the list looked like three destinations.
