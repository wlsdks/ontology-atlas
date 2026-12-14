---
title: Download One File
doc_type: spec
status: superseded
superseded_by: [docs/records/decisions/2026-12-14-download-buttons-back-aba7b2b1-3622-4dac-866b-ae10565af47e.md]
area: product
date: 2026-12-14
decisions: []
---

# Download One File

## Person and moment

A developer who runs Claude Code or Codex (audience: `2026-12-14-overview-window-hero.md`) presses Download on
the site, or *All files and checksums* on the Overview. They want one file for this computer and to know what
opening it does. Second: someone fetching another system's file, or checking one they have.

Remembered for: the file I needed came first, and the page said what opening it does. Observed: only the owner,
2026-12-14, on the live page, translated: "the design is still bad". No visitor has been watched, so criterion 1
records one.

## Today

- Three systems get equal rows (`PlatformRow.tsx:36-141`). At 1440 the page is about 1,910px tall and at
  390 about 2,970px (lead's captures, `download-before-1440.png`, `-390.png`).
- Every install, SmartScreen, libfuse2 and update note is open (`PlatformRow.tsx:22-26,97-101`).
- *Check your download* repeats the systems behind a second control (`FileCheckSection.tsx:53-80`).
- No picture, and no sentence saying what Atlas does (`DownloadFilesPage.tsx:45-63`). SignPath's draft terms ask
  a download page for both that description and the words "Code signing policy" (signpath.org/terms.html, read
  2026-12-14); the footer link has the words (`SiteFooter.tsx:54`).
- `start-path` shows the app's first screen only dimmed behind a dialog; the capture script opens that screen
  undimmed first (`capture-gateway-screens.mjs:209-214`).

## Patterns that already worked

- **One main button, then every system by name** (obsidian.md/download, read 2026-12-14). It fails to show a
  checksum or install help. Borrowed: the order.
- **Progressive disclosure** (nngroup.com/articles/progressive-disclosure/, 2006). It needs the right split and
  a label that says what is inside; it fails past two levels. Borrowed: one level, one label. New in Atlas: each
  system's hash sits with that system's install notes.

## Problem and alternatives

Ranked by value against cost: no file leads; notes for systems the visitor lacks are open; checks sit apart from
their files; no sign of the app. One cause: the page is arranged by kind of fact, not by the one file a visitor
needs.

- **A. Status quo**: complete and stable, but it is what the owner rejected.
- **B. One file leads, then one fixed list of every file (chosen).** The list never depends on the guess, so a
  wrong guess, scripts off and `#windows` links all work. Cost: the visitor's own file appears twice, once
  filled and once quiet.
- **C. The lead, then only the other systems** (the lead's lean): no repeat, but the list changes after load,
  and `/download#mac` would name a place that exists only for some visitors.
- **D. macOS, Windows and Linux tabs, one panel at a time**: shortest, but a wrong guess hides the right file,
  and scripts off stacks three panels.

B keeps 5a4fcec5 (own page, full hashes, one filled control, no file hidden by a guess) and narrows it: hashes
and commands open on request. Its falsifier stands: a visitor who cannot say within a minute which file fits or
how to check it reopens this.

**The picture** is the app's first screen, *Start with a folder*, not the Overview's map: that map is one tab
away, and this visitor's next question is what opens after the install. At this width a whole window would draw
at 0.4 of its size, so it is one pane at 1:1. It needs one new capture.

## Layout

**1440×900** (column 1040px).

1. Lead, two columns, top-aligned. Left, about 480px: H1 `title`; release line; `lead`; the filled button, full
   width, size at its right; requirement in primary ink; one opening note. Right: the picture, 504×400, 1px
   border, caption below. The picture's fixed size sets the block's height, so no guess moves the list.
2. H2 *All files and checksums* (`text-display`), then hairline rows, no cards: macOS, Windows, Linux, Other
   devices. First line of a row: name (`text-title`), requirement, then its file links, right-aligned and quiet:
   `.deb 31.4 MB`. Second line: the closed disclosure under the requirement. Closed system rows share one
   height, set by their two lines.
3. An opened disclosure spans the requirement and file columns: opening note, update note, then `check.title`,
   `check.lead` and today's numbered steps for each of that system's files.

Below `lg` the picture is not drawn and the lead is one column; the Overview shows the app there. **390**: lead;
H2; each system stacks name, requirement, file links that wrap (at least `--touch-target-min` tall), disclosure.
Commands wrap, as today.

The disclosure is a native `<details>`, so it works with scripts off and its text stays in the HTML. Nothing
moves on load; only the disclosure mark turns and Copy becomes Copied.

## Flow

1. When a visitor opens a system's disclosure, its install, update and check facts appear in place; several
   may stay open.
2. When a link names `#mac`, `#windows` or `#linux`, Atlas scrolls to that row and opens its disclosure. With
   scripts off it scrolls there and the disclosure is one press away.
3. When a Linux visitor presses the Overview's Linux button, Atlas opens `/download` at the top, where their
   files lead; the button drops its `#linux` (`DownloadActions.tsx:135`).
4. When the guess is wrong (an Intel Mac and an iPad report a Mac; ChromeOS gets the Mac default), the button
   still names its system and the list is the same. No label claims to know which
   computer this is.

## States

macOS app, every row: Out of scope — the app never offers its own download.

| State | Lead (website) | List (website) |
|---|---|---|
| Mac, unknown desktop, scripts off | `primaryCtaPublished`, `macRequires`, `macSignedNote` | every file |
| Windows | `windowsDownloadCta`, `windowsRequires`, `windowsUnsignedNote` | same |
| Linux x64 | three equal outline buttons with hints, `linuxRequires`; none filled | same |
| Linux on Arm | `sampleCta` filled, `linuxArm` | same |
| Phone or Android tablet | `sampleCta` filled, `handheld` | same |
| Visitor's system has no file in this release | `sampleCta` filled, `notInRelease` | that row: name and `notInRelease`; no tag, file or disclosure |
| Release not published | `sampleCta` filled; the release line says `factUnpublished` | each system: requirement and `factUnpublished`; no disclosure |
| No build record, or unknown | no change | `check.recordMissing` or `recordUnknown`, as today |
| Picture fails | frame keeps its size and shows the alt | no change |
| Clipboard refused | no change | `copyFailed`; the text stays selectable |

## Copy

Keys are under `download.files` unless marked `download.`. Korean is in the pull request, since `docs:language`
keeps Hangul out of `docs/`; ja and zh are translated from en and ko.

| Key | Where | English |
|---|---|---|
| `lead` (changed) | under the release line | Atlas shows a map of your code, kept as Markdown in your repository, and rings each concept whose code a commit changed. Free and open source (MIT), with no account to create. |
| `firstScreen.caption` (new) | under the picture | The first screen of the app. Choose a folder and Atlas draws its documents as a map. |
| `firstScreen.alt` (new) | picture | The first screen of Ontology Atlas, Start with a folder: make a folder for code, for a customer's organization or an empty one, or open the online store example. |
| `detailsLabel` (new) | disclosure | Installing, updates and checksum |
| `handheld` (changed) | phone lead | Atlas is an app for a computer, so it does not run on this device. You can open the sample map here and get the files below on your computer. |
| `linuxArm` (new) | Arm Linux lead | The Linux files are for x64 computers, so they do not run on this Arm one. You can open the sample map in the browser. |
| `linuxAppImageHint` (changed) | AppImage button | other distributions, needs libfuse2 |
| `windowsSigningNote` (changed) | Windows disclosure, after `windowsUnsignedNote` | SignPath Foundation has set up free code signing for this project, and a signing run with a test certificate has passed. The release certificate is not issued yet, so this installer is still unsigned. See the <policy>code signing policy</policy>. |

Reused: `download.heroAllFiles` as the H2, so the Overview's link names where it lands;
`download.primaryCtaPublished`, `windowsDownloadCta`, `sampleCta`, `factUnpublished`. The Windows row's tag is
`statusBeta` · `download.windowsUnsignedShort`, so *unsigned* shows before the file is pressed. A quiet link
prints its extension and size; its accessible name is the matching `filesCta*` or `linux*Cta` with the size. The
disclosure's name includes its system's name.

Remove in all four locales: `thisComputer`, `statusRelease`.

**`docs/guide/code-signing.md`**, the Windows bullet (macOS and Linux stay):

> - **Windows x64**: not signed yet. [SignPath Foundation](https://signpath.org), which signs
>   open-source software for free, has set up signing for this project, and a signing run with a
>   test certificate passed on 2026-12-14. The release certificate is not issued yet. Until it is,
>   the installer stays unsigned and SmartScreen may warn before it runs.

"Once the application is accepted, this applies to the Windows files:" becomes "Once the release certificate is
issued and a release is signed with it, this applies to the Windows files:".

## Deleted

The `FileCheckSection` heading block and system control with its hydration branch; the open notes and the third
column of `PlatformRow`; the "This computer" mark; the *Stable* tag. `FileCheck` and its steps move into the
disclosure. `docs/features/download.md` describes the new page in the same commit.

## Edge cases

An older link to `#faq` or `#screens` still forwards to the Overview. The Korean page shows the Korean capture; ja and zh show the English one. One file or five use the same row. The
page keeps no state, takes no input and has no offline copy.

## Out of scope

The Overview apart from its Linux button's address, and the footer: not what the owner pointed at. Detecting
Intel Macs: a browser does not report it, so the button and *Other devices* say it.

## Acceptance criteria

1. Given someone who has not seen the page, when they open it on their own computer, then within a minute they
   name their file and where its checksum is. Recorded walk, with before and after `pnpm ui:look` captures (en,
   ko; 1440×900, 390×844) on the pull request.
2. Given Mac, Windows and Linux at 1440×900 in en and ko, then the lead's buttons, requirement and note and
   every quiet file link end above 900px, the H2's top differs by at most 1px between the three, and closed
   system rows share one height. `tests/e2e/site/download-files.spec.ts`.
3. With every disclosure closed, the page is at most 1,500px at 1440×900 and 1,900px at 390×844, with no
   sideways scroll at 320. Same file.
4. Given each States row, then its lead shows and at most one control is filled, and every file the release
   holds is in the list in the same order. `DownloadFilesPage.test.tsx`.
5. With scripts off, every file link works, and opening a disclosure by keyboard shows every full hash equal to
   the release facts. `/en/download/#windows` with scripts on opens Windows alone. Same e2e file.
6. No file name, size, hash or date is typed in the components or in `download.files`.
   `DownloadFilesPage.test.tsx`, against a fixture release with other values.
7. The Windows row shows *unsigned* while closed; its disclosure names SignPath Foundation and links the policy;
   the footer link reads *Code signing policy*. No text says the installer is signed. Same e2e file.
8. Given the picture answers 404, then its frame keeps its height within 1px and shows the alt. Each locale's
   crop cuts no word. Same e2e file, and the captures.

## Risks

1. **It looks finished but nobody finds the checksum.** The label names it and the Overview's link lands on the
   same words; criterion 1 asks for it.
2. **The same file twice reads as a mistake.** One is filled with a sentence, the other an extension and a size
   in a complete list. Probe: criterion 1's reader. If it confuses, take C.
3. **A Windows visitor sees the Mac button until scripts run**, as on the Overview today. The button names its
   system. Probe: capture the first paint; if it is noticeable, choose before paint.

## Later

First: say *signed* on the Windows row and in the guide, once a release ships an installer signed with the release
certificate.

## Owner question

None.

## Revisions

- 2026-12-14: first draft.
- 2026-12-14, after the first render, agreed by the lead and the planner: the picture is the Overview's window capture
  cut to its ringed concept (x 262, y 142, width 578) under a line that names it, not the app's first screen. Rendered,
  that screen was grey text and three boxes that read as controls of this page, while the lead promises a map with
  ringed concepts. This replaces *The picture*, its layout numbers and the `firstScreen` keys above: the caption is
  `download.hero.window.caption`, the alt `files.pictureAlt`, and no new capture ships. The lead block keeps the height
  of the tallest lead, three Linux buttons, so the list starts at one height for every system. The site header drops
  its X and LinkedIn links under 380px and from `md` to 68rem, where they widened the page.
- 2026-12-14, after it shipped: withdrawn. The owner preferred the page before it, with one visible button per file for
  every system, and had meant the Overview when calling the design bad. The page is back as it was. Two things stay: the
  Windows note on SignPath, and the header that no longer widens a narrow page.
