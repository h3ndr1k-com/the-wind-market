# Self-hosted UI fonts

Latin cuts of [Inter](https://rsms.me/inter/) and [Space Grotesk](https://fonts.google.com/specimen/Space+Grotesk)
(SIL Open Font License 1.1), vendored so `next build` does not fetch Google Fonts at
compile time (CI flake: `next/font` null URL match when gstatic/css fetch fails).
