---
title: Which hand can press a desktop app for any agent, and what the systems let it do
doc_type: research
status: draft
area: agents
date: 2026-12-25
---

# Which hand can press a desktop app for any agent, and what the systems let it do

**Question.** Can Atlas let every agent look at and press a desktop app, without taking the person's mouse, with the least permission and no licence issue? And who else does it already?

**Answer.** Probably, for an app that is chosen by name in macOS and read through accessibility. Several big agents have a hand already, so it is no lead by itself. No Mac, Windows or Linux desktop was at hand:
**nothing here was tried on a real screen**. The plan's slice 0 lists what has to be.

## Findings

### Who has one already

| Tool | Where | What its own pages say |
|---|---|---|
| Claude Code (S1, S2) | command line on macOS; its desktop app on macOS and Windows | asks for each app; one session at a time; the terminal app has to be given the permission; on 27.3 it cannot click or type reliably when only chosen apps are allowed |
| The ChatGPT desktop app, with Codex (S3) | macOS in the background, Windows in front | cannot run terminal apps or itself |
| GitHub Copilot (S4) | macOS and Windows, preview, off by default | allowed for each app |
| Gemini's Mac app (S5) | macOS 15 on Apple silicon, for paying users in the United States | works in the background, with a live picture and a pause |
| Goose (S6) | macOS, through the program Peekaboo | the person should not touch the mouse meanwhile |
| Orca (S7) | macOS, Windows, Linux; beta | a helper with an identifier of its own |

So the owner's reason holds for the agents outside this table and for having one way for all. It does not hold as "the others cannot".

### What macOS allows since 27.3 (14 December 2026)

- The permission was split: chosen apps, or an override of the system's protection (S8, S9). Older grants stay.
- With chosen apps, three open-source makers report that **calls through accessibility work for a chosen app, and sent keys and clicks are thrown away** (S10, S11, S12). An app that was not chosen answers with an error and no question appears.
- One of them met a second refusal: a helper program inside a big app, which draws its web content, had to be counted apart (S12). That is why web content is the first thing to try.
- macOS charges a program's access to the app that is responsible for it, mostly the one that started it (S13, S14). A permission on Atlas would so reach every command in Atlas's terminals. *Our inference; line 1 of slice 0 tries it.*
- A grant is kept for the signer and the identifier. Two makers write that signed updates keep it and local ad hoc builds lose it (S14, S15).

### The open-source hands

Read as source text, none was run. Code lines are with tests.

| | agent-desktop 1.4.1 (S16) | Cua Driver (S15) | Orca's helper (S14) |
|---|---|---|---|
| Licence | Apache-2.0 | MIT; an optional part for seeing is AGPL | MIT |
| Systems | macOS 13, Windows, Linux | the same three | macOS (its Swift part was read) |
| Without the pointer | by default; it refuses what needs one | yes, with closed calls | with closed calls |
| Closed macOS calls | about 7 names, with ways around them | 28 names | yes |
| Usage reporting | none found in its source | on by default | not looked at |
| Size | about 120,000 lines of core, 64,000 for macOS; 4.4 MB and a helper of 0.55 MB on Apple silicon | 291,000 lines | 9,360 lines |
| Age | 1.0 on 28 October, 1.4.1 on 9 December 2026 | not looked at | not looked at |
| Says something on 27.3 | no | yes | no |

**A window behind has limits.** agent-desktop's page on macOS (S16) says what it refuses there: pop-up and menu buttons, choosing through a menu, buttons whose label ends in "…", right clicks, dragging, and shortcuts that run a menu command.
It also says that Apple's interface parts switch off commands such as Save while their app is not in front. So a native app can be walked only in part from behind; how large a part was not measured. A web-drawn app's own menus are ordinary parts of its page. It hides password fields. On Windows it uses UI Automation, on Linux AT-SPI;
under Wayland there are no keys and no picture of a single window.

**Our own probe.** 161 lines with the `objc2` crates and open calls only (`trusted`, `look`, `press`, `write`). It passes the type check for Apple silicon. It was not run.

### Safety

- Agents follow words planted on a screen. OS-Harm found it in 2 to 20% of runs with models of 2025 (S17); RedTeamCUA names 48 to 83% for some newer ones in whole tasks, and about 10% for the best defended one (S18). The tests differ, so the numbers cannot be compared.
- So the wall cannot be the model. What is left is reach: one app, no password fields, the person's Stop.

### Who would use it

In the 2026 survey of Stack Overflow, 1,030 of 25,767 who named their main work chose "desktop or enterprise applications", 4% (S19). It is a wider group than people who make a Mac app. Atlas has no count of its own users' projects.

### How long a kept way would work

Labels of up to 24 characters in this repository's English texts, the same key and words before and now:

| Days ago | Same key and words | Words still somewhere |
|---|---|---|
| 7 | 84% | 89% |
| 14 | 71% | 80% |
| 28 | 67% | 77% |

One fast-moving repository, and labels only. It speaks against promising that a way kept on the map runs again weeks later.

## What stays unproven

Whether web content answers with chosen apps; how many ordinary tasks reach their end with the app behind; whether the pointer, the front app and typing stay untouched; how often macOS asks again; speed; whether Korean text arrives whole; every line on Windows and Linux; whether the borrowed hand
does better than an agent's own. Apple's own pages were left to a person, as this repository rules. Qwen Code's page did not load.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Computer use in Claude Code](https://code.claude.com/docs/en/computer-use) | Anthropic, undated | 2026-12-25, full | All rights reserved; ideas only | Limits, permission, 27.3 | ours | asserted |
| S2 | [Claude Code on desktop](https://code.claude.com/docs/en/desktop) | Anthropic, undated | 2026-12-25, part | All rights reserved; ideas only | macOS and Windows | ours | asserted |
| S3 | [Computer use in the ChatGPT desktop app](https://learn.chatgpt.com/docs/computer-use.md) | OpenAI, undated | 2026-12-25, part | All rights reserved; ideas only | Background, what it cannot do | ours | asserted |
| S4 | [Computer use in Copilot](https://docs.github.com/en/copilot/concepts/agents/computer-use) | GitHub, undated | 2026-12-25, part | no licence seen; ideas only | Preview, per app | ours | asserted |
| S5 | [Gemini computer use on the Mac](https://thenewstack.io/gemini-mac-computer-use/) | The New Stack, 2026-11 | 2026-12-25, part | no licence seen; ideas only | Who gets it, how it works | ours | asserted |
| S6 | [Goose with Peekaboo](https://goose-docs.ai/blog/2026/04/29/computer-controller-peekaboo) | Goose maintainers, 2026-04-29 | 2026-12-25, part | no licence seen; ideas only | Hands off the mouse | ours | asserted |
| S7 | [Orca, computer use](https://orca.dev/docs/cli/computer-use) | Orca maintainers, undated | 2026-12-25, part | no licence seen; ideas only | Beta, three systems | ours | asserted |
| S8 | [macOS 27.3 released](https://letsdatascience.com/news/apple-releases-macos-golden-gate-273-with-tighter-app-permis-199d6ddb) | the site's authors, 2026-12-14 | 2026-12-25, part | no licence seen; ideas only | The date | ours | asserted |
| S9 | [macOS 27.3 and desktop access](https://www.macrumors.com/2026/11/16/macos-27-3-full-desk-access) | MacRumors, 2026-11-16 | 2026-12-25, part | no licence seen; ideas only | The split | ours | asserted |
| S10 | [Rectangle, pull request 2015](https://github.com/rxhanson/Rectangle/pull/2015) | its contributors, 2026 | 2026-12-25, part | MIT (repo-wide) | Check for one app | ours | measured |
| S11 | [Poltergeist, permissions](https://github.com/mattias-arrelid/poltergeist/blob/main/docs/permissions.md) | its maintainer, 2026 | 2026-12-25, part | Apache-2.0 (repo-wide) | Sent events are dropped | ours | measured |
| S12 | [EnviousWispr, issue 5279](https://github.com/saurabhav88/EnviousWispr/issues/5279) | its contributors, 2026 | 2026-12-25, part | GPL-3.0 (repo-wide); ideas only, no code | Helper refused apart | ours | measured |
| S13 | [The curious case of the responsible process](https://www.qt.io/blog/the-curious-case-of-the-responsible-process) | Qt, undated | 2026-12-25, part | no licence seen; ideas only | Who is charged | ours | measured |
| S14 | [Orca, source and notes on macOS permissions](https://github.com/stablyai/orca) | Orca maintainers, undated | 2026-12-25, part | MIT (repo-wide) | Inheriting, own identifier, its helper | ours | rule |
| S15 | [Cua, source and documentation of its driver](https://github.com/trycua/cua) | Cua maintainers, undated | 2026-12-25, part | MIT (repo-wide; one optional part AGPL) | Reporting, closed calls, updates | ours | rule |
| S16 | [agent-desktop, source](https://github.com/vercel-labs/agent-desktop) | Vercel Labs, 2026-12-09 | 2026-12-25, part | Apache-2.0 (repo-wide) | What it does and refuses | ours | rule |
| S17 | [OS-Harm](https://arxiv.org/abs/2506.14866) | its authors, 2025 | 2026-12-25, part | no licence seen; ideas only | Planted words | ours | measured |
| S18 | [RedTeamCUA](https://arxiv.org/abs/2505.21936) | its authors, 2025 | 2026-12-25, part | no licence seen; ideas only | Planted words in whole tasks | ours | measured |
| S19 | [Stack Overflow survey data, 2026](https://github.com/StackExchange/Survey) | Stack Exchange, 2026 | 2026-12-25, part | ODbL and DbCL | Main kind of work | ours | measured |
