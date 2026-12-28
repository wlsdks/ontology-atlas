---
id: c5bb7611-9432-4929-8ec8-b171843f0a5c
date: 2026-12-28
---
## 2026-12-28 — `/download` opens on every file as a button and one window of the app

**Why**: the owner, 2026-12-28, a day after v2.18.0: the page looks seriously bad; redesign it now and forget the old one. It was three rows of requirements with no picture and no sentence of what Atlas is, though a person who comes from GitHub may see nothing else first.
**Prior**: overturns the three-row layout 5a4fcec5-c01e-4fed-8396-46f2eaf3fdd7 set and aba7b2b1-3622-4dac-866b-ae10565af47e restored. Keeps the four tabs and the 2000px limit of the first, the visible button per file of the second, and the introduction by the report of 167a9895-9af7-48ad-915c-8e2391d5f372.
**Decision**: one screen at 1440x900 says what Atlas is, offers every file as a button in one order with only what matters before the press under it, and shows one real window with the agent's report. Below: three steps after the download, what differs per system, and the file check in a fold. No motion.
**Dissent**: the Windows warnings make three lines beside one-line neighbours. The headline is untested on people who have never used an agent. In a tablet's width the window's text is about 10px. A folded check is easier to miss.
**Falsifier**: of five developers new to Atlas who see it for five seconds, fewer than four say it hands work to an agent and tells what was left out, or fewer than four pick the right file within ten; or DMG and EXE downloads in the 14 days after the deploy fall more than 30% below the 14 before.
**Owner**: Stark, 2026-12-28.
