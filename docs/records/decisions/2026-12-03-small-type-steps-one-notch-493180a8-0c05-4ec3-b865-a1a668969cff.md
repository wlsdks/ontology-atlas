---
id: 493180a8-0c05-4ec3-b865-a1a668969cff
date: 2026-12-03
---
## 2026-12-03 — The four small type steps rise one notch

**Why**: owner, 2026-12-03 (in Korean): asked to review every screen including text size after 2.9.0 and found the app plain. A rendered census of 15 screens on the storefront folder found the rail labels, outline and draft chips at 9.5px and most secondary text at 11px; Hangul at 9.5px on the 14-inch display the owner uses reads as noise.
**Prior**: keeps 2026-09-12 (the ramp is in `rem`, each numerator a multiple of 0.5 over 16) and the fixed-scale contract of 2026-07-24 (36px chrome, 20px rail icon); only the values of four steps change. Keeps 2026-11-12 (a control's height picks its step).
**Decision**: caption 9.5 to 10.5px, label 11 to 11.5px, body 12.5 to 13px, body-lg 14 to 14.5px. Leading stays on its 2px grid (14, 16, 20, 22), title and above, the reading size and the map canvas labels do not move. Weighed against a text-size preference, which leaves every first look at the small size.
**Dissent**: denser screens (Git history, the concept list, settings) show slightly fewer rows, and caption and label are now 1px apart.
**Falsifier**: a label that fit before clips or wraps at the 1040px app floor, or the owner says a screen now looks crowded in the installed app.
**Owner**: Stark
