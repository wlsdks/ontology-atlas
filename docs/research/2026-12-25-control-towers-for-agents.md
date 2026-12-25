---
title: Control towers for coding agents, and what only a map can add
doc_type: research
status: draft
area: agents
date: 2026-12-25
---

# Control towers for coding agents, and what only a map can add

What do the tools that watch or run several coding agents already do, and what is left for Atlas? None of 16 tools, on the pages read, names the
part of the product an agent changes, or warns that two agents work on one feature. Smaller tools do one of these each, and Atlas's own map is
ready for the first and not yet for the second (S1 to S14, and the count below).

## Findings

"Yes" and "part" are what a tool's own page says. "Not on the pages read" is not "cannot". No tool was run. Pages were read through a reader that
shortens them, many as copies of October to December 2026.

| Tool | Sessions started elsewhere | Answer from elsewhere | Overlap of two agents | Shares or keeps the Mac |
|---|---|---|---|---|
| Claude Code agent view (S1) | part: once sent to the background | part: reply yes, permission by attaching | not on the pages read | part |
| Codex app (S2) | not on the pages read | yes, phone | not on the pages read | part: no sleep while running |
| Nimbalyst (S3) | **yes, Claude Code and Codex, live** | yes, phone | part: a session commits only its own lines | part; menu bar item that names sessions |
| CCC (S4) | **yes, reads each program's files, 13 programs** | yes, in the app | not on the pages read | a login service |
| Orca (S5) | part: history | yes, phone | not on the pages read | **yes: awake, resources, hibernation** |
| Vibe Island (S6) | part | **yes: approve, answer, read a plan, round the notch** | not on the pages read | not on the pages read |
| Conductor, Herdr, Emdash, cmux, Superset (now Paradev), Sculptor, Vibe Kanban, Cursor, GitHub, Warp | no, or part | mixed | not on the pages read; Paradev says changes can still conflict | part |

**Beyond files.** Foremerge warns before code is written when two agents declare opposing work on one thing; agents must declare it, and it misses one thing under two
names (S7). Clash tries the merge between worktrees (S8). Agent Ops Dashboard draws files as a live treemap with collisions (S9). Code Swan says on a pull request which
features a change touches (S10). Nobody was found who tells it of running agents, undeclared, in the product's own names.

**The menu bar.** Tailscale's item hid behind the notch until it
shipped a window as well (S11). CodeIsland drew about 10% of a core for one sleeping session and 1.2% with a still picture (S12). CodexBar's change list holds several repairs of idle CPU (S13).
tray-icon 0.27, which Atlas uses, caps an icon at 22 pt and takes a picture without a scale as one pixel a point (S14).

**What Atlas's own map can say.** Merges into `main` of the 14 days to `c1b7474bdb`, each from its first own commit to its merge, against the map of that commit.

| Count | All 236 merges with app code | The 193 with up to 60 app files |
|---|---|---|
| touch a file that a capability, or one of its elements, cites | 106 (45%) | 66 (34%) |
| the same, or a file in the folder of a cited one | 180 (76%) | 137 (71%) |
| pairs under way at the same time | 841 | 281 |
| pairs that changed one file in common | 256 (30%) | 26 (9%) |

Of the 585 pairs without a common file, 8 shared a concept by a cited file and 126 more only by folder. Twelve of the pairs that shared a place either way, drawn at random and read by title, were
mostly unrelated work. In 147 of the 585 one side imports a file the other changed; in most of twelve drawn the file was a shared part (a dialog, a helper).

**A waiting hook leaves the question open**, tried on 2026-12-25 with Claude Code 2.1.358 in a virtual terminal, two sessions with a `PermissionRequest` hook given for that run by `--settings`. The question
stood in the terminal while the hook waited. In one session *Yes* was pressed there 6 s later and the command ran at once, with the hook still alive 4 s after; in the other the hook said `allow` after 15 s and
the command ran. So both places can answer, and the menu bar has to look whether a request still stands before it sends one. One run each; a denial, a late answer and background sessions were not tried.

## What stays unproven

- Whether a person wants to be told of two agents on one feature, and how often it is right to tell. Titles were read, not changes.
- Folder rules were a script's, looser than the app's own rule, which takes a folder only when one concept alone has a file in it. So the app's share lies between the two rows.
- How a panel under a menu bar item behaves on macOS 27, and what Apple's own guidance asks of such an item. Apple's developer pages are for a person to read here, so
  nothing from them is cited; a person reads the menu bar page of the interface guidelines, and one day on a Mac answers the rest.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Agent view](https://code.claude.com/docs/en/agent-view.md) and [hooks](https://code.claude.com/docs/en/hooks) | Anthropic, undated | 2026-12-25, part | no licence seen; ideas only | states, fields, what a hook may answer | ours | asserted |
| S2 | [Settings](https://learn.chatgpt.com/docs/reference/settings.md) and [hooks](https://learn.chatgpt.com/docs/hooks.md) | OpenAI, undated | 2026-12-25, part | no licence seen; ideas only | no sleep while running; a hook needs trust | ours | asserted |
| S3 | [Release announcements](https://nimbalyst.com/docs/getting-started/release-announcements.md) | Nimbalyst, 2026-09-24 | 2026-12-25, part | no licence seen; ideas only | live outside sessions, menu bar, a view named Atlas | ours | asserted |
| S4 | [CCC](https://getccc.dev) | CCC, undated | 2026-12-25, part | no licence seen; ideas only | 13 programs, sessions started by hand | ours | asserted |
| S5 | [Settings](https://orca.dev/docs/settings) | Orca, undated | 2026-12-25, part | no licence seen; ideas only | awake, resources, hibernation | ours | asserted |
| S6 | [Approve from the notch](https://vibeisland.app/guides/approve-ai-agent-permissions-from-notch/) | Vibe Island, undated | 2026-12-25, part | no licence seen; ideas only | answers outside the terminal | ours | asserted |
| S7 | [Foremerge, limitations](https://github.com/naw103/foremerge/blob/main/docs/limitations.md) | naw103, undated | 2026-12-25, part | not checked; ideas only | declared scopes, and their limit | ours | asserted |
| S8 | [Clash](https://github.com/clash-sh/clash) | clash-sh, undated | 2026-12-25, part | not checked; ideas only | merges tried between worktrees | ours | asserted |
| S9 | [Agent Ops Dashboard](https://github.com/Pa8dy/Agent-Ops-Dashboard) | Pa8dy, undated | 2026-12-25, part | not checked; ideas only | files as a live treemap | ours | asserted |
| S10 | [Code Swan](https://code-swan.com/) | Code Swan, undated | 2026-12-25, part | no licence seen; ideas only | features a change touches | ours | asserted |
| S11 | [macOS notch escape](https://tailscale.com/blog/macos-notch-escape) | Tailscale, undated | 2026-12-25, part | no licence seen; ideas only | an item nobody could see | ours | asserted |
| S12 | [CodeIsland issue 299](https://github.com/wxtsky/CodeIsland/issues/299) | a user, undated | 2026-12-25, part | not checked; ideas only | CPU of a moving picture | ours | measured |
| S13 | [CodexBar change list](https://raw.githubusercontent.com/steipete/CodexBar/main/CHANGELOG.md) | steipete, undated | 2026-12-25, part | not checked; ideas only | repairs of idle CPU | ours | asserted |
| S14 | [tray-icon 0.27.0](https://github.com/tauri-apps/tray-icon/tree/tray-icon-v0.27.0/src/platform_impl/macos) | Tauri Programme, undated | 2026-12-25, part | Apache-2.0 or MIT; nothing copied | how an icon is sized | ours | measured |
