---
title: Allowed to press chosen apps only, our tool finished 16 of 20 tasks and a borrowed one 5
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

# Allowed to press chosen apps only, our tool finished 16 of 20 tasks and a borrowed one 5

## In short

Can an AI agent use the desktop app that a person is building, without reaching other apps or disturbing the person?
The narrow permission held, and 50 presses never changed the app in front or moved the pointer. Getting work done was
harder. With the app behind other windows, an open-source tool that we had borrowed finished 5 of 20 tasks, and we had
asked for 14. A small tool of our own finished 16. Claude Code drove the borrowed one, and what drove ours was not
recorded, so this does not compare the tools alone.

Nothing is built yet. The agent session that wrote our tool also judged it, in one trial.

## Why we asked

In our plan, any AI agent may press buttons and type in the app that a project builds, and a borrowed tool does the
pressing (decision `c0c52617-d997-4159-9a8a-3f960f54fc8b`). The plan is for Ontology Atlas, our desktop app for work
that is handed to agents. Letting an agent press is acceptable only if it can reach no other app and the person can go
on working.

## How we tested

Programs on macOS can read and press the windows of others through a permission called Accessibility. It can be
limited to chosen apps. We gave it to one helper program, signed with a certificate we had made ourselves, for four
apps. They were a sample in SwiftUI, one in the Tauri® framework, one in Electron 40.9.3, and a copy of Atlas.

Two tools did the same 20 tasks, five in each app:

- The borrowed tool was agent-desktop 1.4.1 (Apache-2.0), driven by Claude Code with Claude Sonnet 5.6.
- Our own is about 200 lines long and can do two things. It looks at the app, or it acts on a part by its number and
  answers what is new and what is gone. We did not record who or what drove it.

The plan for the trial lists the kinds of task: add, change and remove an entry, find one by its words, pick from a
pop-up menu, open a dialog and cancel it, save and open again, and one that has to fail. We read the results of our
tool from the app's own state or files. How those of the borrowed one were read was not recorded. We had fixed seven
conditions before the runs and never changed them.

No person typed. The typing was system key events made by the trial.

**Environment.** One Mac with an Apple M5 Pro (18 cores, 64 GB) and macOS 27.3, on battery, for one evening. Seven
agent sessions were open. Over the whole evening the 1-minute load was 5.7 at the start and 11.8 at most. The effort
settings of the models were not recorded.

## What we found

### The borrowed tool missed the mark for tasks

The borrowed tool needed 14 of 20. The table counts the tasks that each tool finished:

| App, 5 tasks each | Borrowed tool | Our tool |
|---|---|---|
| SwiftUI sample | 2 | 5 |
| Tauri sample | 3 | 5 |
| Copy of Atlas | 0, it did not find the hidden window | 5 |
| Electron sample | 0, it could not read the app, even with 40 s | 1 |
| All | 5 of 20 | 16 of 20 |

Our plan had said, like the borrowed tool, that pop-up menus and dialogs need the app in front. That is not so. In the
SwiftUI and Tauri samples they opened with a plain accessibility press while the app stayed behind.

In the Electron sample our tool finished only 1 of 5 tasks, and we do not know why. Writing text works. A press
answers "done", but when we watched from inside the page, no click arrived, not even in front or with the permission
for the whole Mac. It had worked once earlier that evening.

### Four of the seven conditions were met

Conditions 2 and 6 give in brackets what we had asked for:

| Condition | Measured | Met |
|---|---|---|
| 1. The permission is narrow | It read a chosen app (160 parts) and pressed it. Access to TextEdit, which was not chosen, was refused. The bare program without the permission was not trusted | yes |
| 2. It works on web content | 19 of 20 parts do what a click does (18 needed). 10 of 10 Korean sentences were saved (9 needed) | yes |
| 3. Nobody is disturbed | 50 presses that took effect changed the app in front 0 times and moved the pointer 0 times. All 270 keys and 205 writes that the trial itself sent to TextEdit arrived | yes, with typing by events and Electron left out |
| 4. It lasts | Three versions, each signed again, brought no new question. We did not restart the Mac, and the setup was not found at the first try | partly |
| 5. It is fast, and gone afterwards | 20 looks at 557 parts: median 301 ms, longest 324 ms. No process was left 60 s after the last call | yes |
| 6. It gets far enough, for any agent | The borrowed tool finished 5 of 20 tasks (14 needed) | **no** |
| 7. It is better than the function built into Claude Code | Not measured | not judged |

The setup for condition 4 went wrong at first. Asking for a permission for one app put no entry in the system's list.
The maintainer found nothing to switch on and had to tell us. After the general question the entry was there, and the
setup took under 2 minutes.

### "Done" does not prove that anything happened

WebKit, the engine that shows web pages, takes a text only in a field that has the focus. Otherwise it answers "done"
and writes nothing. So a tool should look at the app again after every act.

## What we changed

We built nothing. Pull request #5301, which also brought this post, put the figures into the research file of the plan
and revised the plan. The plan says what follows when only the borrowed tool fails: our own small tool is grown into a
part of Atlas. That would overturn the maintainer's choice of the borrowed one, so it waits for the maintainer.

## What this does not show

- Only Claude Code drove the borrowed tool. The sign-in of Codex had run out, and we left out OpenCode with the
  maintainer's leave.
- We did not test the function for this that Claude Code has itself, so condition 7 is open. Switching it on would
  have held for all of the maintainer's projects, and we stopped there.
- We did not run the tasks with the app in front, where the mark is 17, and we did not restart the Mac.
- The figures 5 and 16 do not compare the two tools alone. Claude Code drove the borrowed one, and we did not record
  what drove ours.
- The session that wrote our tool also judged it. We did not record repeats of the tasks, so 5 and 16 have no spread.
- 5 of 20 describes one version under this narrow permission, and not the borrowed tool in general.
- No person typed beside it, and our helper was not signed with a Developer ID, the usual certificate for Mac apps.

The result holds for macOS 27.3 and these versions. To test it again, give a helper one chosen app, let it look at an
app that was not chosen, and expect a refusal. We deleted the code of the trial.

## Sources

- The facts file of the trial of 25 December 2026, for every figure above. It is not public.
- Pull request #5285: the plan, its conditions and the kinds of task, before the runs. Pull request #5301: what
  changed afterwards.
- Decision `c0c52617-d997-4159-9a8a-3f960f54fc8b`: the choice of a borrowed tool.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-25, except where it names a later day.

Text CC BY 4.0; code MIT.

Tauri® is a trademark of its respective owner.

Reworded (2027-01-02): the first version is in the repository's history.
