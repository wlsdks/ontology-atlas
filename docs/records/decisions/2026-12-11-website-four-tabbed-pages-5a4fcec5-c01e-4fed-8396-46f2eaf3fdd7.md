---
id: 5a4fcec5-c01e-4fed-8396-46f2eaf3fdd7
date: 2026-12-11
---
## 2026-12-11 — The website splits into four tabbed pages: Overview, Download, Changelog, Guide

**Why**: owner, 2026-12-11: rebuild the download page, with clear per-platform files, release facts with checksums and the build record, and pages split by top tabs. One page now serves "what is it" and "get the file" in nine sections; a Linux visitor gets the DMG; no page shows the build record. Orca and Zed keep Download and Changelog on their own pages; none of Orca, Zed, Ghostty or Obsidian shows a checksum.
**Prior**: overturns 2026-07-28 "the map is the page" and 2026-10-03's canonical `/download`. Narrows 2026-07-28 "gateway-style landing": top bar, no rail, one filled control per page stand. Stand: c5fa907d (moves to `/overview` unchanged), ce69837e, b00a0928, 36af7b02, 1a879ed6. Takes over the website part of 1e60c9fb's spec.
**Decision**: `docs/specs/2026-12-11-website-restructure.md`. A browser at `/{locale}/` goes to a new `_site` route `/overview`, today's landing; `/download` holds the platform cards, the release line, full hashes with a command per OS, and `gh attestation verify` only for recorded files. The app shows only Guide and Changelog. Static; no new outbound call.
**Dissent**: keeping the landing at `/download` and moving files to a new address keeps inbound links and the canonical, under a URL that names the wrong page; an anchored bar (option B) changes no route. Two pages may split the story from the button.
**Falsifier**: `/download` over 2000px at 1440×900 or 462 KB brotli; a first-contact visitor who cannot say within a minute which file fits or how to check it; installer downloads at zero over three releases after deploy; a command shown for a file that fails verification.
**Owner**: Project owner asked for the rebuild on 2026-12-11; the option awaits their mockup review.
