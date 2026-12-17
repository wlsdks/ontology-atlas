---
id: 11d68159-a1af-45bd-b56a-0cd0fdbbcfc1
date: 2026-12-17
---
## 2026-12-17 — Atlas ships no phone or tablet app, so the app drops its touch-only floor and tab-bar reserve

**Why**: The owner decided on 2026-12-17 that no mobile app will ship. The app's smallest window is 1040×720, so phone and touch rules in app code paid for screens no one can open.
**Prior**: Overturns the 2026-07-27 record "Mobile/tablet and responsive belong in one seat" for the app (the seat keeps only the website's widths) and the 2026-08-05 record "Lay the finger floor with actual height" (`.atlas-touch-floor` on chip, row, pill, segment, field and checkbox label). Keeps the 2026-08-05 icon-shape record: `.touch-hit-expand` and the coarse `--control-h-*` promotion stay for the website.
**Decision**: Delete `.atlas-touch-floor` and its literal uses, the coarse-pointer search-palette rule below 1024, the `GestureHint` widget (it only ever showed to a coarse pointer), and `--topology-mobile-bottom-tab-reserve`; each use takes the value it has in a desktop window, almost always 0. The website stays responsive with one phone smoke for the gateway and `/download`; every control keeps the WCAG 2.5.8 24px target; the map keeps trackpad pinch.
**Dissent**: The website's guide chapter rows and the download page's segmented control also wore the floor, so on a phone they fall from 44px to their desktop height (at least 24px, AA). A website-only floor could have kept 44 there.
**Falsifier**: A phone or tablet build of Atlas is planned, or a website visitor on a phone reports a missed tap on a guide row or a download segment.
**Owner**: stark
