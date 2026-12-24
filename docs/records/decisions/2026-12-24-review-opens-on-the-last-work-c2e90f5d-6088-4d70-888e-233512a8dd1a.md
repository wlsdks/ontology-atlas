---
id: c2e90f5d-6088-4d70-888e-233512a8dd1a
date: 2026-12-24
---
## 2026-12-24 — Review opens on To review when a last work changed code

**Why**: With no tab chosen and nothing to recheck, Review opened on Merged, so the last work, which To review now begins with, stayed out of sight for exactly the person whose documents are up to date.
**Prior**: Narrows 11505f44: To review still comes first and still lists what to recheck. Its later rule, Merged when that list is empty, now also needs that no last work changed code.
**Decision**: With no tab chosen for the folder and none in the address, Review opens on To review when a last work that changed code exists or the list holds a row, and on Merged when it is known that there is neither. Until one of these is known no tab is selected. The tab is taken once and never changes while the page is drawn.
**Dissent**: A person who opens Review for the merged digest, with nothing to recheck, takes one more press the first time; the tab they choose is then kept.
**Falsifier**: Reopen if people with nothing to recheck are seen to leave To review for Merged at once, or if the wait before the first tab is noticed on a large repository.
**Owner**: Jinan
