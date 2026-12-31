---
title: What the relations between tickets can tell, and what they cost to read
doc_type: research
status: draft
area: agents
date: 2026-12-31
---

# What the relations between tickets can tell, and what they cost to read

Which relations between tens of thousands of tickets would tell a developer something, and can they be read fast enough? One held up: work meant for
one part that also changed another. Parts that merely change together said nothing new, and no line foretold the next month well enough to give advice.
Reading 30,000 tickets takes seconds once and under 0.2 s after that, on Linux.

There are too few real tickets to count. **History stands in for them**: 7,337 first-parent changes of `main` at `88c58c6e8`, read on 2026-12-31. A *part* is
`src/<layer>/<name>`, `src-tauri/crates/<name>` or a composition; tests, documents and messages are no part. The area in a commit title, as in `fix(map):`,
stands in for a ticket's scope. A title is written after the work and a scope before it, so real scopes may be missed more or less often.

## What was tried

| Probe | Result | Reading |
|---|---|---|
| Parts changed together, 90 days, 1,263 changes | of changes with 2 to 8 parts, 138 pairs met 5 times or more; 2 were 3 times over chance and in 30% of the smaller one's changes: work-status with work-tracks, agent-files with architecture | nothing the names do not say |
| Meant for A, changed B too: 8 or more for A, 3 or more for B, 30%, twice chance | 49 lines | too many; many join a screen and its engine |
| The same, 5 or more for B, a third, B in at most a fifth of all | 28 lines; at the end of 21 no concept of the map has its file | the map lacks a name there |
| Does a line of three months hold in the fourth? Mark set beforehand: half of the later works, and twice chance. Five windows | 35 of 130 (27%), 28 of 72 (39%) and 41 of 100 (41%) at three strengths; by chance 9%, 14% and 13% | **failed the first half** |
| Code changes that also touch tests, documents or translations, 1,241 changes | tests 88%, documents 78%, translations 48%, any 93% | these must not count as outside |

*Limits:* one repository with an unusual pace; titles name areas unevenly (599 of the 1,263 changes, 129 names); the concept's file was matched by its
`path` alone, and Atlas's own placing knows more, so 21 of 28 is an upper guess.

## Ten of the lines, for tuning the words and limits

| Work titled | Also changed | Times | One of them |
|---|---|---|---|
| talk | crates/agent-programs | 5 of 8 | #5408 |
| talk | crates/terminal-host | 5 of 8 | #5421 |
| organization | crates/organization-documents | 20 of 34 | #5268 |
| work | crates/started-work | 17 of 34 | #5545 |
| harness | widgets/harness-setup | 7 of 14 | #5493 |
| mac-hand | crates/source-rules | 5 of 8 | #5443 |
| chat | views/library | 6 of 14 | #5469 |
| agents | widgets/vault-agent-panel | 6 of 18 | #5413 |
| git | widgets/git-repository | 8 of 21 | #5510 |
| app | entities/vault-session | 5 of 11 | #5343 |

## What it costs

Made-up tickets of about 2.6 KB in the shape of `ontology-atlas-ticket/v1`, with titles and parts of real changes. The reader is a program of the
standard library alone that splits lines as `page.rs` does; Atlas's own does more and will take longer. Linux, 4 cores, ext4; the first figure with the disk cache dropped.

| | 1,000 | 10,000 | 30,000 | 50,000 |
|---|---|---|---|---|
| List the folder and read every ticket, cold | 0.09 s | 0.76 s | 2.2 s | 4.0 s |
| The same, warm | 0.01 s | 0.13 s | 0.37 s | 0.78 s |
| Index of scopes and taken-up lines | 60 KB | 560 KB | 1.7 MB | 2.8 MB |
| Opening again: load it | 1 ms | 2 ms | 5 ms | 9 ms |
| and look at each file's time, warm to cold | 2 to 10 ms | 12 to 49 ms | 42 to 159 ms | 71 to 317 ms |
| and work out the lines of 90 days | under 1 ms | 1 ms | 3 to 4 ms | 4 to 6 ms |
| Memory of the whole program | 2 MB | 5 MB | 11 MB | 14 MB |

Changed files from Git: one `diff-tree --stdin` for 30,000 pairs took 4.2 s, 7,336 real ones in 1.2 s; the same as separate runs took 31 ms each, so 30,000
would take a quarter of an hour. Kept by id, the files of 30,000 changes are 4.8 MB (33,169 names, 722,507 mentions) and go through in 2 ms.

**Not measured:** a Mac, where opening many small files may be slower; Atlas's own reader; the map's placing of 33,000 files.

## What other tools do

- CodeScene draws modules that change together, also by the ticket id in a commit, and says that this is "neither good nor bad" by itself (S1). It has no plan to compare with.
- Jira rolls links up to a level and opens the issues behind a line (S2). People must have typed the links. *Taken:* roll up, then open.
- Beads Viewer works out nine graph measures over typed blocking links (S3). A ticket here has none.
- Linear filters the issues when a bar is pressed (S4). *Taken:* a figure leads to its tickets.

On the pages read, none compares what an agent said it would change with what it changed.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Change coupling](https://codescene.io/docs/guides/technical/change-coupling.html) | CodeScene, undated | 2026-12-31, part | no licence seen; ideas only | what coupling means, its levels | quoted | asserted |
| S2 | [Dependencies report](https://confluence.atlassian.com/jirasoftwareserver101/the-dependencies-report-in-advanced-roadmaps-1455426747.html) | Atlassian, undated | 2026-12-31, part | no licence seen; ideas only | roll-up, links behind a line | ours | asserted |
| S3 | [Beads Viewer](https://raw.githubusercontent.com/Dicklesworthstone/beads_viewer/main/README.md) | Dicklesworthstone, undated | 2026-12-31, part | not checked; ideas only | measures and the links they need | ours | asserted |
| S4 | [Insights](https://linear.app/docs/insights.md) | Linear, undated | 2026-12-31, part | no licence seen; ideas only | a bar filters the issues | ours | asserted |
