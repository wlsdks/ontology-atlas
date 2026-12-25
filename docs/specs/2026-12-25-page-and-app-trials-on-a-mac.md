---
title: "Two trials on a Mac before anything is built: the page and the app"
doc_type: spec
status: draft
area: agents
date: 2026-12-25
decisions: [bb8b6127-db6e-46df-a1e8-2869e4d602df, c0c52617-d997-4159-9a8a-3f960f54fc8b]
---

# Two trials on a Mac before anything is built: the page and the app

## Decision

**Measure first.** Two plans rest on what only a Mac can tell. This says how one session on the owner's Mac finds it out with nothing but this repository. The pass lines stand in the two specs and are not
changed here: [the page](2026-12-25-press-the-page-and-prove-it.md), [the app](2026-12-25-press-the-app-you-build.md).

## Rules for both

- **One after the other**, the page first, and not beside [the conversation's own day](2026-12-25-the-task-as-a-conversation.md): each measures speed or memory. First write down macOS, the chip, memory and what else runs. With a build or a test of another session under way, wait.
- **Nothing goes into Atlas.** Every program here is made in a new folder outside the repository and deleted at the end. No app code, no release.
- **Downloads and installs need the owner's word first**, by name and version: `wry` and `tauri` for the page; `agent-desktop`, Electron and the `objc2` crates for the app.
- **What only the owner can do** is asked for in one go, at the start of each trial: the macOS permissions, typing Korean by hand (two minutes), and leave to draw on their plans for line 6 and 7 of the app.
- **No trial lasts over days.** What only time shows, such as how often macOS asks again, is told by the product when it happens.
- **At the end** the figures go as one table into the research file of that plan, with every failed or skipped line, in a pull request of documents only. Then each program the trial started is ended, and the folder and the permission are removed.
- A failed line is reported. It is not tuned until it passes, and no pass line is moved.

## 1. The page (half a day)

Research: [which engine shows the page](../research/2026-12-25-which-engine-shows-the-page.md).

**To make:** a small Tauri app with a page of its own on the left and the tried view on the right.

1. `tauri` 2.13.1 with `macos-private-api` and without `unstable`; `wry` 0.58.2 beside it. In the setup take the window and call `wry::WebViewBuilder::new().with_url(..).with_bounds(..).build_as_child(&window)`. Keep the view, or it closes.
   Add a navigation handler that lets only `http` and `https` on `localhost`, `127.0.0.1` and `[::1]` through, and a new-window handler that answers `Deny`. This much type-checks for macOS; it has not run.
2. *The picture:* `takeSnapshotWithConfiguration:completionHandler:` of the view's `WKWebView`, reached by `wry::WebViewExtMacOS`.
3. *The test page*, on a local server: 5,000 rows, a text field, a `contenteditable`, a button that runs an endless loop, a clock, a file chooser and a button that copies. A script counts the gaps between animation frames while it scrolls for 10 s.
4. Build it once signed, with the Developer ID when the owner gives leave, since an `http` page may open in a development run and not in the signed app.

| Line | How it is read |
|---|---|
| scrolling | frames under 60 a second, here and in Safari on the same page, three times each |
| Korean | the owner types five sentences in the field and in the editor; compared letter by letter with the written original |
| `http` opens in the signed app | the page's text is there |
| the divider | dragged for 5 s in a screen recording; frames with a gap counted |
| a picture | time from the call to the answer, 20 times; the median |
| memory given back | `footprint` of the view's process with the page open, and of what is left 60 s after closing |
| a hanging view | while the loop runs, the left page answers a press within 100 ms |
| real pointer events | mouse events of the system given to the view (`NSEvent`, sent to that view and not to the screen) open the file chooser and copy, and the owner's pointer stays where it is |

Then `pnpm dev` of this repository is opened in the view once, and what differs from Safari is written down.
The probe on places (40 parts drawn at random, a reader who does not see Atlas's answer) needs no Mac and is not part of this day.

## 2. The app (a day)

Research: [which hand can press a desktop app](../research/2026-12-25-a-hand-for-desktop-apps.md). It needs macOS 27.3 or later.

**To make:**

1. *Our own small hand*, about 160 lines of Rust with `objc2-application-services` and `objc2-core-foundation`, open calls only:
   `trusted <bundle id>` prints `AXIsProcessTrusted()` and, for one app, `AXIsProcessTrustedWithOptions` with the key `kAXTrustedCheckOptionTargetBundleIdentifier`, looked up while running because older systems lack it;
   `look <pid>` walks `AXChildren` from `AXUIElementCreateApplication`, at most 5,000 parts, 2 s for an answer, and prints role, name (`AXTitle`, else `AXDescription`, `AXPlaceholderValue`), the time taken and how many parts were refused (`kAXErrorAPIDisabled`);
   `press <pid> <name>` performs `AXPress` on the one part of that name and does nothing when two share it; `write <pid> <name> <text>` sets `AXValue` and reads it back. A part with the subrole `AXSecureTextField` is neither read nor written. It posts no key and no click.
2. *Its app bundle*, since macOS charges a program's access to the app that started it: an `.app` with an identifier of its own and `LSUIElement`, signed with a certificate that stays the same. Start it with
   `open -W -n --stdout <file> Hand.app --args look <pid>`, never straight from the terminal.
3. *The borrowed hand:* agent-desktop at its tag `v1.4.1` (Apache-2.0), built from source in the same folder and put into a second bundle in the same way. Its background way is the default; `--headed` is never used.
4. *Four things to press:* a sample each in SwiftUI (a list, a pop-up menu, a sheet, Save), Tauri and Electron (the same as a web page), and a new copy of Atlas from `pnpm walk`'s build, which has an identifier of its own.

**The owner sets once**, in System Settings under Accessibility: *Choose Apps* for the hand, with the four apps. Atlas itself and the terminal get nothing.

| Line of the spec | How it is read |
|---|---|
| 1. the narrow permission | `look` and `press` on a chosen app; the same on TextEdit, not chosen, has to be refused; the bare program started from a terminal inside Atlas has to be untrusted |
| 2. web content | 20 things to press in the new Atlas copy, written down by a person before the hand looks; then 10 Korean sentences by `write`, saved and opened again |
| 3. nobody disturbed | 50 presses while a script types into TextEdit's own window by accessibility and the owner types for two minutes: front app and pointer read every 50 ms, letters compared |
| 4. it lasts | the hand rebuilt three times with the same certificate and a new version, and the Mac started anew once; the grant read after each, and every question of macOS counted |
| 5. fast and gone | time of `look` at about 500 parts, 20 times; processes of the hand 60 s after the last call |
| 6. any agent, far enough | agent-desktop's own MCP server, read by Claude Code, Codex and OpenCode, three tasks each; then the 20 tasks below with the app behind, and again with it brought to the front where that is needed |
| 7. is it better | the same 20 tasks by Claude Code's own function under *Choose Apps*, with the owner's leave to give their terminal app the permission for that hour; taken back afterwards |

*The 20 tasks*, five for each app, are written down before the first one runs: add, change and remove an entry; find one by its words; pick from a pop-up menu; open a dialog and cancel it; save and open again; one that has to fail.

## What the figures decide

| Trial | Passed | Missed |
|---|---|---|
| The page | its slice 1 | scrolling, typing or opening: Chrome in a window of its own, and the owner is asked; another line changes the plan first |
| The app | its slice 1, after the page's | as its spec says for each line |

## States

Website: none. Nothing here is seen by a person who uses Atlas.

## Acceptance criteria

1. **Another session could do it again.** Given the tables in the research files, then each line has its figure, how often it was read, and the versions of everything that took part.
2. **Nothing is left.** Given the end of a trial, then no program it started runs, its folder is gone and the permission is removed.

## Revisions

- 2026-12-25: first draft, from the plans' slice 0 and the notes of the runs on Linux.
- 2026-12-25: both trials run in one evening. Differences from this page: no person typed, the trial's own key events went through the system's input method; no restart of the Mac; OpenCode and Claude Code's own function left out, Codex not signed in.
