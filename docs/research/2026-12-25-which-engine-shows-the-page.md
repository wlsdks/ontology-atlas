---
title: Which engine shows the page a person develops, and how a press leads to the map
doc_type: research
status: draft
area: agents
date: 2026-12-25
---

# Which engine shows the page a person develops, and how a press leads to the map

**Question.** How can Atlas show the page under development on macOS, Linux and Windows, with nothing to install and no licence issue, and take a press on it to the code and the map?

**Answer.** With the web engine Atlas already draws itself with, as a second view in its window. A press gives the file in dev builds; the place on the map is certain for few files and
a guess for half. Tried on a Mac the same evening: scrolling, typing, memory and opening the page hold; **the divider does not follow without a gap** ([figures](#tried-on-a-mac)).

## Findings

### Others already have a browser

| Tool | Has | What its pages do not say |
|---|---|---|
| Orca (S1, S2) | a real Chromium, through Electron, for each worktree; a press sends selector, source file and note to the agent | which part of the product it is; pictures before and after made by the tool |
| Claude's desktop app (S3) | a pane for the dev server; the agent checks its own change with pictures, on by default | the same; its page names it for the desktop app only |
| OpenAI's desktop app (S4) | a pane with notes on elements, own profile | the same |
| VS Code (S5) | an element goes to the chat; a page is shared with the agent by a press | the source file, the map |

So a browser is expected, and it is no lead.

### Engines

| Way | No Chrome needed | Linux | Who keeps it safe | What was found |
|---|---|---|---|---|
| Installed Chrome or Edge, out of sight, picture streamed | no | if installed | its maker | since Chrome 136 it needs a profile folder of its own (S6); a company can forbid the control (S7) |
| Chromium's own builds, downloaded | yes | yes | **nobody**: best effort, no self-update, any revision (S8). A list of macOS builds names four, none notarized or updating itself (S9) | |
| Chrome for Testing, downloaded | yes | x64 and arm64 (S10) | whoever fetches each version | Google's build, not the open-source one; about 199 MB zipped for Linux, "All rights reserved" in its notice (S11). Google's terms forbid passing its software on (S12) |
| Chromium inside the app, Tauri 3 | yes | yes | Atlas, with each release | alpha; hundreds of megabytes more (S13) |
| **The system's engine**: WebKit on macOS and Linux, WebView2 on Windows | yes, Atlas needs it already | yes | the system or its maker | two views in one window are supported by the library Tauri uses (S14) |

- **The streamed picture has known holes.** Lists drawn by the system do not appear in it, which at least four projects report in the titles of their issues; frames came out soft on dense screens until one tool changed its capture (S15).
- **Terms.** In the terms read of Chrome, Google and Edge (S12, S16, S17) no sentence forbids a program from starting an installed browser with a profile of its own. Edge forbids "work around any technical limitations", which is vague. The copy of Chrome's own page looked shortened. This is our reading, not legal advice. With the system's engine the question does not arise.
- **The second view type-checks for macOS** with `wry` 0.58.2 beside Tauri 2.13.1, without Tauri's `unstable` feature: address rule, no bridge, a store of its own, a picture. It was not run. On Linux, Tauri's own runtime puts such a view into a container of the window, which is the way to follow; on Wayland it is untried here.

### From a press to the file

Small dev builds, drawn in a simulated page (jsdom), the label inside a button pressed:

| Framework | File | Line | The component that uses it |
|---|---|---|---|
| React 19.3 | yes | yes | yes, with line |
| React 18.3 | yes | yes | yes, with line |
| Vue 3.5 | yes | no | yes, without line |
| Svelte 5.63 | yes | yes | the enclosing elements |

All through Vite. Next.js, Angular, Astro and pages drawn by a server were not tried; a production build tells none of it.

*Without a framework's help:* of 9,832 different English strings of this repository, 52% lead through their message key to one file, 10% to several, 38% to none, mostly because the key is put together while running. Good as a second way, not as the first.

### From the file to the place

1,089 files of this repository that draw elements, against its own map of 121 documents:

| The file's place | Share of files |
|---|---|
| cited itself | 3% |
| one document cites its folder or slice | 51% |
| several do, half of the time four or more | 46% |

Whether the 51% are right was not read. An earlier count found the folder rule weak for telling that two changes touch one feature. So the place has to be offered as a guess.

### Pressing for an agent, without Chrome

The same script read, pressed, wrote Korean, ticked and chose in a form of React 19, Vue 3 and Svelte 5, and opened a Radix menu and chose in it; each form then sent the right values. In a simulated page, not in a real engine. A press by script is marked as untrusted by the browser, so what asks for a real hand (choosing a file, the clipboard, full screen) will not follow it.

### Tried on a Mac

2026-12-25, Apple M5 Pro, macOS 27.3, Tauri 2.13.1 with wry 0.58.2, a second view in one window. Other sessions worked on the same Mac; the load is named where it matters.

| Pass line of slice 0 | Figure | Read | Passed |
|---|---|---|---|
| a long list at 60 frames a second, as Safari | 60.0, 60.1, 60.1; no gap over 25 ms. Safari 59.8, 60.1, 60.1; one gap of 52 ms while another session built | 3 times 10 s each | yes |
| Korean in a field and an editor | 10 of 10 sentences exact. Key events made by the trial went through the system's input method; no person typed | 5 and 5 | yes |
| an `http` page of this computer in the signed app | opens, this repository's `pnpm dev` page too. Signed ad hoc and hardened; no Developer ID was at hand | 3 addresses | yes |
| the view follows the divider without a visible gap | a gap in 322 of 629 frames, widest 14 pt; again 237 of 616, widest 10 pt (load 4.1 both times) | 2 times 5 s | **no** |
| a picture in under 300 ms | median 4.4 ms, longest 11.3; 28 ms as PNG | 20 | yes |
| 90% of the memory back within 60 s | 101 MB more while open, all back within 5 s, the process gone | 3 | yes |
| Atlas's page usable while the view hangs | answers in 1.6 ms, longest 1.7 | 20 | yes |
| real pointer events | the file chooser opens and copying works; pointer and front app stayed | 6 | yes |

- A repair for the divider (move the side that shrinks first, then wait for the drawing) was written and **not** measured: in the trial it never moved the divider.
- Links, redirects, new windows, `file:` addresses and a frame of another site were refused, 5 of 5.
- The input method works only while the window takes the keys; a plain title bar makes the page 32 pt shorter than the window's content.

## What stays unproven

A person's own typing, a build signed with a Developer ID, the repair of the divider, and everything on Linux and Windows.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Orca, browser pages of its documentation](https://github.com/stablyai/orca/tree/main/docs/site/content/docs/browser) | Orca maintainers, undated | 2026-12-25, full | MIT (repo-wide) | What its browser and Design Mode do | ours | asserted |
| S2 | [Orca, package list](https://github.com/stablyai/orca/blob/main/package.json) | Orca maintainers, undated | 2026-12-25, part | MIT (repo-wide) | Electron and agent-browser are used | ours | rule |
| S3 | [Claude Code on desktop](https://code.claude.com/docs/en/desktop) | Anthropic, undated | 2026-12-25, part | All rights reserved; ideas only | The Browser pane and its check | ours | asserted |
| S4 | [Browser in the ChatGPT desktop app](https://learn.chatgpt.com/docs/browser) | OpenAI, undated | 2026-12-25, part | All rights reserved; ideas only | Notes on elements, own profile | ours | asserted |
| S5 | [Integrated browser](https://code.visualstudio.com/docs/debugtest/integrated-browser) | Microsoft, undated | 2026-12-25, part | no licence seen; ideas only | Element to chat, sharing by a press | ours | asserted |
| S6 | [Changes to remote debugging switches](https://developer.chrome.com/blog/remote-debugging-port) | Chrome team, undated | 2026-12-25, part | no licence seen; ideas only | Own profile folder since 136 | ours | rule |
| S7 | [RemoteDebuggingAllowed](https://learn.microsoft.com/en-ie/deployedge/microsoft-edge-browser-policies/remotedebuggingallowed) | Microsoft, undated | 2026-12-25, part | no licence seen; ideas only | A company can forbid it | ours | rule |
| S8 | [Download Chromium](https://www.chromium.org/getting-involved/download-chromium/) | Chromium authors, undated | 2026-12-25, part | no licence seen; ideas only | Best effort, no self-update | ours | rule |
| S9 | [Chromium for macOS, builds compared](https://chromiumbuilds.org/macos/) | not named, undated | 2026-12-25, part | no licence seen; ideas only | Four builds, none notarized | ours | asserted |
| S10 | [Chrome for Testing](https://github.com/GoogleChromeLabs/chrome-for-testing) | Google Chrome Labs, undated | 2026-12-25, part | Apache-2.0 (the repository, not the browser) | Its platforms | ours | rule |
| S11 | [Pull request 928 of a package collection](https://github.com/gominimal/pkgs/pull/928) | one contributor, undated | 2026-12-25, part | no licence seen; ideas only | Size and notices in the package | quoted | asserted |
| S12 | [Google Terms of Service](https://policies.google.com/terms) | Google, undated | 2026-12-25, part | All rights reserved; ideas only | No passing on of its software | ours | rule |
| S13 | [CEF in Tauri 3](https://v3.tauri.app/develop/cef) | Tauri, undated | 2026-12-25, part | no licence seen; ideas only | Alpha, size, platforms | ours | asserted |
| S14 | [wry 0.58.2, source](https://docs.rs/crate/wry/0.58.2) | Tauri contributors, undated | 2026-12-25, part | MIT or Apache-2.0 | Child views and their platforms | ours | rule |
| S15 | [agent-browser issue 2195](https://github.com/vercel-labs/agent-browser/issues/2195) | its contributors, 2026-10-22 | 2026-12-25, part | Apache-2.0 (repo-wide) | Soft frames and their cause | ours | measured |
| S16 | [Chrome additional terms](https://www.google.com/chrome/terms/) | Google, undated | 2026-12-25, part | All rights reserved; ideas only | Nothing found against starting it | ours | rule |
| S17 | [Edge terms](https://explore.microsoft.com/en-us/edge/terms) | Microsoft, 2026-09 | 2026-12-25, part | All rights reserved; ideas only | Section 2.8 | quoted | rule |
