---
id: 32da0cde-e8ed-41d4-815e-37aaf6ec7f18
date: 2026-12-24
---
## 2026-12-24 — A slice that works alone lands alone; an integration branch carries at most four

**Why**: owner, 2026-12-24, after #4977 (490 files) took hours to land. Of the 300 merges before it, 45 of the 50 over 100 files were joined branches. Median files and hours from first commit to main: one branch 5 and 0.2 (146 merges), two to four joined 15 and 0.9 (115), five to ten 163 and 4.3 (18), over ten 236 and 8.6 (21).
**Prior**: overturns 77b860b5's "never a pull request per slice" for slices that work alone, and bounds its integration branch; its light slice checks, single CI run and local merges stand, as does 9f2c7994 (no squash, rebase or cherry-pick). 77b860b5 was made because per-slice landing took all day; since then a push reuses its tree's verdict, checks follow the change, a head behind `main` merges when it shares no file, and macOS leaves pull requests.
**Decision**: a slice that works without the others gets its own pull request. Slices that need each other join one integration branch of at most four, landed the day it opened; `integration:add` refuses a fifth unless `--over="<why>"` names why it cannot land apart, which the pull request shows. A larger feature lands in several such branches in turn, each leaving `main` working.
**Dissent**: more pull requests mean more CI runs, and one Rust pull request already fills most of the 20 jobs a free account runs at once, so several opened together queue; a feature reaches `main` in parts, so an unfinished part must stay out of the menus; joined size may follow from large features rather than cause slowness, and the figures cannot tell the two apart.
**Falsifier**: over the two weeks to 2027-01-07, the median merge is still over 6 files (12 before) or its 90th percentile over 60 (166 before); or `--over` is used in more than one integration in five; or runs waiting for a free runner make the median pull request slower than 15 minutes.
**Owner**: Stark
