---
title: A borrowed hand ended 5 of 20 app tasks, our small one 16
doc_type: experiment
status: historical
area: agents
id: 2026-12-25-a-hand-for-the-app-you-build
date: 2026-12-25
subjects:
  - pressing a desktop app
  - macOS Accessibility with chosen apps
method: trial
metrics:
  pass_lines: 7
  pass_lines_met: 4
  tasks: 20
  tasks_done_borrowed_hand: 5
  tasks_done_own_probe: 16
  tasks_needed: 14
  presses_that_took_effect: 50
  front_app_changes: 0
  pointer_moves: 0
  look_ms_median: 301
  look_ms_max: 324
verdict: inconclusive
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 64
  load_avg_1m_start: 5.7
  load_avg_1m_max: 11.8
  concurrent_agent_sessions: 7
  worktrees: 9
  chip: "Apple M5 Pro"
  os: "macOS 27.3 (26C62)"
  node: "v24.16.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: claude-opus-5-6 unrecorded; tasks: claude-sonnet-5-6 unrecorded"
  ci_runner: none
  base_commit: "7d7c8d4e5143a9f9e0b2554ddd6a6108a94a172a"
links:
  - https://github.com/wlsdks/ontology-atlas/pull/5285
  - decision c0c52617-d997-4159-9a8a-3f960f54fc8b
---

# A borrowed hand ended 5 of 20 app tasks, our small one 16

## Question

Can an agent use the desktop app a person is building, with a permission for that app only and without disturbing
the person? The narrow permission holds, and 50 presses changed the front app 0 times and moved the pointer 0 times.
Reach is the problem: with the app behind other windows, the open-source hand we borrowed ended 5 of 20 tasks. The
line was 14. A probe of our own, about 200 lines long, ended 16.

## Why it mattered

The plan (decision `c0c52617-d997-4159-9a8a-3f960f54fc8b`) lets any agent press the app a project builds, through a
borrowed hand. That is only acceptable if no other app is opened to the agent and the person can keep working.

## Method

macOS can limit its Accessibility permission to chosen apps. One helper, signed with a self-made certificate, got it
for four: samples in SwiftUI, in the Tauri® framework and in Electron 40.9.3, and a copy of Atlas.

- **Borrowed hand:** agent-desktop 1.4.1 (Apache-2.0), driven by Claude Code with Sonnet 5.6.
- **Our probe:** two tools. One looks; the other acts on a part by its number and answers with what is new and what
  is gone.

Both got the same 20 tasks, five for each app. The probe's results were read from the app's own state or files. The
seven pass lines were fixed before the runs and never changed.

**No person typed.** The typing was system key events made by the trial.

Environment: one Mac, one evening, on battery, with other agent sessions at work. The load in the frontmatter covers
the whole evening. The models' effort settings were not recorded.

## Results

| Line | Measured | Passed |
|---|---|---|
| 1. Narrow permission | chosen app read (160 parts) and pressed; TextEdit, not chosen, refused; the bare program without the permission untrusted | yes |
| 2. Web content | 19 of 20 parts do what a click does (18 needed); 10 of 10 Korean sentences saved (9 needed) | yes |
| 3. Nobody disturbed | 50 presses that took effect: front app 0 changes, pointer 0; 270 keys and 205 writes into TextEdit all arrived | yes, typed by events; Electron left out |
| 4. It lasts | three re-signed versions, no new question; no restart; setup not found at the first try | partly |
| 5. Fast and gone | 557 parts, 20 looks: median 301 ms, longest 324 ms; no process 60 s after the last call | yes |
| 6. Far enough, for any agent | borrowed hand 5 of 20 (14 needed) | **no** |
| 7. Better than Claude Code's own function | not measured | not judged |

| App, 5 tasks each | Borrowed hand | Our probe |
|---|---|---|
| SwiftUI sample | 2 | 5 |
| Tauri sample | 3 | 5 |
| Atlas copy | 0, its hidden window was not found | 5 |
| Electron sample | 0, not read, also with 40 s | 1 |

**Menus and dialogs (shown).** In the SwiftUI and Tauri samples, pop-up menus and dialogs opened with the plain
accessibility press while the app stayed behind. Our plan, like the borrowed hand, had said that they need the front.

**Electron (unknown).** Writing works. A press answers "done", but watched from inside the page no click arrives,
not even in front or with the broad permission. It had worked once earlier that evening.

**Line 4 (shown).** The question for one app put no entry in the system's list, so the maintainer found nothing to
switch on and had to say so. After the general question the entry was there, and the setup took under 2 minutes.

**"Done" is no proof (shown).** WebKit takes a text only in a focused field; otherwise it answers "done" and writes
nothing. Look at the app again after every act.

## What we changed

The figures went into the plan's research file and the plan was revised, both in the pull
request that brought this post. The plan says
that if only the borrowed hand fails, the probe is grown into Atlas's own. That would overturn the maintainer's
choice of the hand, so it waits for the maintainer. Nothing was built.

## What it does not show

**Not judged at all:**

- **Any agent but Claude Code.** Codex's sign-in had run out; OpenCode was left out with the maintainer's leave.
- **Claude Code's own function.** Its documentation says it cannot click or type reliably with chosen apps and asks
  for the whole Mac. Switching it on would have held for all of the maintainer's projects, so we stopped there and
  did not test that statement.
- **Tasks with the app in front**, where the line is 17.
- **A restart of the Mac.**

**Thin:**

- The session that wrote the probe also judged it. Repeats of the tasks were not recorded, so 5 and 16 carry no
  spread.
- 5 of 20 describes one version under this narrow permission, not the borrowed tool in general.
- No person typed beside it. One Mac, one evening, no Developer ID.

The result holds for macOS 27.3 and these versions. To test it again, give a helper one chosen app, let it look at
an app that was not chosen, and expect a refusal. The trial code was deleted.

## Sources

- The trial session's facts file of 2026-12-25: every figure above.
- Pull request #5285: the plan and its pass lines, before the runs.
- Decision `c0c52617-d997-4159-9a8a-3f960f54fc8b`: the choice of a borrowed hand.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.

Tauri® is a trademark of its respective owner.
