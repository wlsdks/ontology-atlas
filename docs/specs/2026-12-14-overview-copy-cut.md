---
title: Overview Copy Cut
doc_type: spec
status: historical
area: product
date: 2026-12-14
decisions: [aa4ed384-6706-4f44-a12d-ec9ff6500605]
---

# Overview Copy Cut

## Person and moment

A developer who hands changes to Claude Code or Codex opens `/{locale}/overview/`
in the minute after the agent says "done" (the `marketer`'s brief, 2026-12-14;
decision 1c8b10e1). They should leave with one sentence: after the agent's
commits, Atlas marks the concepts whose code changed, on a Markdown map in the
repository, so they recheck those, not the whole diff. Then someone learning
coding agents; the forward deployed engineer keeps the organization section.

Observed: only the owner, relayed by the lead on 2026-12-14: the page has too
much text. Measured: 1,929 whitespace tokens in `<main>` of
`out/en/overview/index.html` (lead's scratch count). No visitor has been
watched reading it; criterion 1 records one.

## Today

- **Measure.** The lead's count splits HTML text on spaces, so the Moru line,
  drawn one letter per `<span>` (`TypedLetters.tsx:9-18`), counts once per
  letter. The same file measured as this spec counts (criterion 2) holds
  **1,743 words**: hero 192, Codebase 153, organization 212, demo 29, build 334
  (Harness film 144 of it), screens 158, start 111, source 88, FAQ 340,
  closing 55, colophon 55. That letter run is not a screen-reader bug: it is
  `aria-hidden` beside an `sr-only` copy of the whole sentence
  (`BuildWithMoru.tsx:346-355`).
- **Hero** (`hero/HeroSection.tsx`): lead and network line (`:58-66`), the
  download controls, trust line, *All files and checksums* (`:86-92`),
  `OtherComputers` (`:94`), then `ModeDoors` (`:98`) and a release facts strip
  (`:100-108`: version, requirement, size, SHA-256).
- **Doors** (`hero/ModeDoors.tsx`): three points per door (`:10`, `:48-57`)
  under each body, picture and caption.
- **Build chapter** (`DownloadPage.tsx:74-78`): demo, Moru game, `HarnessFilm`,
  screens. The screens stage leaves Harness out because the film shows it
  (`ScreensStage.tsx:16-26`), orders tabs by the rail (`:38-40`,
  `shared/config/destinations.ts:25-38`) and opens on the first (`:62`).
- **Open source** (`OpenSourceSection.tsx`): four folder links and four
  repository links (`:17-29`), a contribution drawing (`:108-192`).
- **FAQ** (`model/use-faq-entries.ts:25-34`): four questions; requirements has
  a second paragraph on running MCP from source (`:29`); the FAQPage markup
  quotes the same strings (`model/faq.ts:19-29`).
- **Closing** (`ClosingSection.tsx:63-73`): a second facts strip.
- **Homes that exist.** `/download` states other computers
  (`files/OtherDevicesRow.tsx:16`), each file's requirement, version and full
  SHA-256 (`DownloadFilesPage.test.tsx:107-122`); `docs/guide/trust.md:55-79`
  lists every outbound path. No guide chapter covers organization folders
  (`gateway-doc/model/guide-pages.ts:12-27`).
- **Catalogue rules.** Every locale must hold exactly `en`'s keys
  (`scripts/i18n/check-translation-coverage.mjs:235-253`, run by
  `message-catalog-rules.contract.test.ts`). The folder word is *folder*, a
  node is a *concept* (`scripts/lib/i18n/locale-vocabulary.mjs:2-35,173-179`).
- **Checks that read removed keys.** `check-desktop-readiness.mjs:855` and
  `validate-messages.test.mjs:96` read `factShaLink`;
  `web-surface-smoke.spec.ts:47-49` and `gateway-layout-crossing.spec.ts:41`
  press `gateway-other-*`. `check-hosted-download-surface.mjs:274-288` reads
  keys this spec keeps.

## Patterns that already worked

- **Concise, objective web copy** (Morkes and Nielsen, 1997,
  nngroup.com/articles/concise-scannable-and-objective-how-to-write-for-the-web/):
  half the words scored 58% better usability, no promotional language 27%,
  combined with scannable layout 124%. Fails when the cut takes something a
  reader needed; the authors say so. Borrowed: count the words, cut
  adjectives, keep each fact once.
- **Inverted pyramid** (Pöttker, *Journalism Studies* 4(4), 2003): the claim
  first, detail after, so a reader who stops early still has the point. Fails
  when context falls off the bottom. Borrowed: each section's first sentence
  carries its claim; detail goes to the page that owns it.
- **Progressive disclosure** (Nielsen, nngroup.com/articles/progressive-disclosure/,
  2006): primary content up front, secondary content one step away. Fails when
  the secondary content is needed to act and nobody finds the step. Borrowed:
  versions, checksums and other computers move behind *All files and
  checksums*. New in Atlas: the step is a page that already exists.

## Problem and alternatives

Ranked by what a cut gives back to the developer against its cost:
(1) the first screen, read by everyone; (2) the Harness film, 144 words off
the thesis; (3) the organization points, 65 words for a second person;
(4) the FAQ and start bodies, which repeat the hero; (5) the open-source
tour and the two facts strips, which `/download` and GitHub already hold. All
five are string and markup removals, so one slice takes them.

- **A. Status quo**: 1,743 words; the claim sits among version strips, a
  film of another screen and four folder links. Lost: the owner's complaint.
- **B. Cut inside each section (chosen)**: about 870 words, every standing
  decision kept, no route.
- **C. Remove whole sections** (Moru game, three screens tabs, the Moru
  playground) to reach the marketer's 750: reverses 1b68d199, 329aa9df and
  984fb946 and drops the page's only hands-on proof. Lost: three decisions
  for 120 words; listed under Later with what would make each next.
- **D. Split into more site tabs** (an FAQ page): a route added is one-way and
  the FAQ belongs beside the download. Lost.

Where this spec drifts from the marketer's brief, and why:

- Total about 870, not 750: about 280 words are locked (H1 by 1c8b10e1,
  download controls, trust line, game labels, FAQ drawing labels).
- First screen: 71 words of prose; the four control labels (18 words) are
  counted separately.
- Organization section: no link; no page about organization folders exists.
- Screens: tabs stay in rail order (329aa9df) and Merged is the tab shown on
  load. With the film gone, Harness returns as a tab, which is why it left.
- Removing the film overturns the "harness films" place in d568e02b's page
  order; the lead records it.

## Flow

1. When the developer opens `/en/overview/`, Atlas shows the headline, the
   lead, the network line, the download controls and trust line, then the
   Codebase section with its picture and caption.
2. When they read on, the organization section shows title, body, picture and
   caption, without points.
3. When they reach the build chapter, the demo, the Moru game with its shorter
   honesty line and the screens stage open on Merged.
4. When they reach the start, source, FAQ and closing sections, each holds the
   copy below and no facts strip.
5. When their computer is one the app does not run on (the page cannot tell an
   Intel Mac from Apple Silicon), they press *All files and checksums*, and
   `/download` names the sample map and the MCP server from source.
6. When the organization picture fails to load, its section keeps its height
   and shows alt, title, body and caption.

## States

| State | Web | macOS app |
|---|---|---|
| Release published, Mac visitor | `primaryCtaPublished` with size, `trustLine`, `heroAllFiles`; no facts strip | Out of scope — the app never renders `/overview` |
| Nothing published | `sampleCta` leads; no version shown on this page; `/download` says `factUnpublished` | Out of scope — as above |
| Windows visitor | `trustLineWindows`; Mac control secondary | Out of scope — as above |
| Linux or phone visitor | `trustLineLinux` or `trustLineHandheld`; *All files and checksums* leads to `files.otherDevices` | Out of scope — as above |
| Picture fails | alt, `doors.*.caption`, title and body remain | Out of scope — as above |
| Scripts off or reduced motion | all copy in the document; stage on Merged | Out of scope — as above |

## Copy

Every key below changes in `messages/{en,ko,ja,zh}/download.json`. Korean is
in the pull request (`docs/` holds no Hangul); the builder translates ja and
zh, Japanese captions using the `sourceWord` column's word for a source. **Removed in all four
locales**: `otherComputers`; `factVersionLabel`, `factRequiresLabel`,
`factChangelogLabel`, `factChangelogValue`, `factShaLink`, `factMinOsSuffix`;
`doors.code.points`, `doors.fde.points`; `build.sub`; `harnessFilm`;
`source.forks`, `source.caption`, `source.graph`, `source.dir`,
`source.contribute`, `source.security`, `source.issues`, `source.releases`;
`faq.items.requirements.source`. Unchanged: headline, trust lines, doors'
titles, cues, alts, `doors.code.caption`, demo, `moru.*`, `faq.items.privacy`,
`faq.items.difference`, the closing.

| Key | Where | English |
|---|---|---|
| `hero.lead` | under the H1 | Recheck those, not the whole diff: Atlas marks each part whose code was committed after the map described it. |
| `hero.network` | under the lead | No Atlas backend: your agent talks to its own provider; the update check to ontologyatlas.com can be turned off. |
| `doors.code.body` | Codebase | An atlas folder in your repository holds one Markdown file per concept: what a part of the code does, why, and what depends on it. Your agent drafts and reads these files over MCP; you review each change as a Markdown diff. |
| `doors.fde.body` | organization | Your coding agent turns your notes and the customer's documents into claims, each marked written, said or seen, with its date and exact words. No code is read. |
| `doors.fde.caption` | its picture | A sample folder, in English: the manual and the claims lead name different approvers, so the Map marks Accounts differ. |
| `build.honesty` | under the game | A guided sample. In the app, Build the first map has Claude Code or Codex write your repository's concepts and relations over MCP. |
| `screens.sub` | under the title | Captured from the app. |
| `screens.caption.architecture` (new) | Harness tab | What your agents read in this repository, largest file first. |
| `screens.caption.library` | Wiki tab | A sample wiki; the page whose source changed is marked. |
| `screens.caption.automations` | Automations tab | A weekday check of that wiki, finding one changed source. |
| `screens.caption.projects` | Overview tab | This repository on one page: its domains, concepts and wiki. |
| `screens.caption.changes` | Merged tab | One day's merged changes, grouped by the area each touched. |
| `screens.caption.git` | Git tab | This repository's Git history, read as the concepts each commit changed. |
| `start.step1.body` | step 1 | Atlas reads the Markdown already there or starts an atlas/ folder, and shows the path before it writes. |
| `start.step2.body` | step 2 | Your coding agent writes a first map in one run. Undo any change, or have Atlas ask before every write. |
| `start.step3.body` | step 3 | In {agents} › {mcp}, press {connect} for Claude Code or Codex, then restart it. |
| `source.sub` | open source | The app, the MCP server and the CLI sit in one repository. |
| `faq.items.requirements.a` | FAQ 1, JSON-LD | {linux, select, shipped {An Apple Silicon Mac, a Linux x64 computer or, as a beta, a Windows x64 one} other {An Apple Silicon Mac or, as a beta, a Windows x64 computer}}, with Claude Code or Codex signed in. Building the map counts toward that agent's own usage, and the code it reads goes to its provider, as when you code with it. |
| `faq.items.agentSummary.a` | FAQ 3, JSON-LD | You can, but its answer is its own account, not a check. Atlas reads the files that changed: the map marks each concept whose code was committed after it was written, and the Merged screen lists what each merge into main touched. |

Markup that goes: `OtherComputers` (its `wayInLinks` and `INLINE_LINK_CLASS`
stay for `/download`), both `FactsStrip` uses with `FactsStrip` and
`release-fact-rows`, the points list in `ModeDoors`, `HarnessFilm` with
`ui/film/`, `lib/harness-film/`, its `harness-film*` pictures and capture step,
the drawing, folder and link lists in `OpenSourceSection`, `SectionIntro`'s
sub in the build section. Screens gains `architecture` (picture `harness`) as
its first tab and opens on `changes`.

## Edge cases

- **Counts**: six tabs, four FAQ rows, two doors; none varies with data. The
  star count is the committed `REPO_FACTS` figure.
- **Longest strings**: Korean `doors.code.body` and `faq.items.requirements.a`;
  both shorter than today's.
- **First run, Hangul input, moved folder, two edits**: none — the page opens no
  folder, takes no input and writes nothing.
- **Offline**: a missing picture follows flow step 6.
- **macOS 13**: the requirement leaves this page; `/download` states it, and
  macOS refuses the app with its own message.

## Out of scope

- The headline, trust lines and download controls: decisions 1c8b10e1 and
  1baf33c8 hold them.
- The Moru game's own lines and the playground entry: decisions 1b68d199,
  d2502059 and 984fb946; Later 2.
- `faq.items.privacy` and `faq.items.difference`: they carry must-survive
  claims, and rewording them saves under ten words in four locales.
- The colophon: legal text.
- Link-preview cards and page metadata: they quote the headline, not these
  strings.

## Acceptance criteria

1. **The moment, captured.** `pnpm ui:look` captures of `/en/overview/` and
   `/ko/overview/` at 1440×900 and 390×844, before and after, are attached to
   the pull request; a developer who uses a coding agent, new to Atlas, reads
   the first screen for 30 seconds and says what Atlas marks and when. Fails on
   "it marks my edits right away" or no answer.
2. **Word budget.** Given `pnpm build:site`, the text of `<main>` in
   `out/en/overview/index.html`, without `<script>`, `<style>`, `aria-hidden`
   subtrees and the colophon `<footer>`, split on whitespace, holds at most
   **880** tokens with a letter or digit (today 1,688); inside `gateway-hero`
   and outside `gateway-doors`, the H1 and paragraphs hold at most **71** and
   the controls at most **20**. `tests/e2e/gateway/site-prerender.spec.ts`.
3. **Claims survive.** On the page: `trustLine` once in the hero and once in
   the closing; `heroWindowsCta` with `windowsUnsignedShort` once Windows is
   published; `hero.network`; `faq.items.privacy.a` and `.updates`;
   `start.step1.body` (path before writing); `start.step2.body` (undo);
   `faq.items.difference.a` (declared relationship, not runtime proof); no
   string in any `download.json` says a mark follows an agent "run".
   `DownloadPage.test.tsx`, its no-backend and Apple tests rewritten to these keys.
4. **Gone, everywhere.** The page holds no `gateway-facts`,
   `gateway-other-computers`, Harness film, door points, `gateway-source-graph`
   or requirements second paragraph; no catalogue holds a removed key;
   `message-catalog-rules.contract.test.ts` and
   `user-facing-vocabulary.contract.test.ts` pass. `DownloadPage.test.tsx`,
   `OpenSourceSection.test.tsx` (its link test keeps "every link opens this
   repository without a referrer"; the contribution test goes with the
   drawing).
5. **Screens.** Tabs read Harness, Wiki, Automations, Overview, Merged, Git;
   Merged is active on load; Home selects Harness. The rail-order test in
   `DownloadPage.test.tsx`, updated.
6. **FAQ says what its markup says.** Four rows; each row's paragraphs equal
   the FAQPage answers word for word, requirements in one paragraph.
   `FaqSection.test.tsx`.
7. **Recovery.** Given an unsupported computer, *All files and checksums* in the
   hero opens `/download`, whose `files.otherDevices` links the sample map and
   `guide/connect-agent`; given the organization picture answers 404, its
   section keeps its height and shows alt, title, body and caption.
   `web-surface-smoke.spec.ts` and `gateway-layout-crossing.spec.ts` press the
   hero's controls instead of `gateway-other-*`; `overview-doors.spec.ts`.
8. **First view still holds.** 1c8b10e1's first-view and phone checks pass in
   en, ko, ja and zh; `pnpm messages:coverage -- --locale ja` and `zh` pass.
   `overview-doors.spec.ts`. The version-not-stale case moves to
   `DownloadFilesPage.test.tsx` if that file does not already pin it;
   `check-desktop-readiness.mjs` and `validate-messages.test.mjs` read a key
   that remains.

## Risks

1. **A Mac on macOS 13 downloads anyway**, since the requirement left the page.
   Answer: the call to action names Apple Silicon and `/download` states
   macOS 14; probe: issues or messages about an app that will not open, over
   14 days. Reverse by adding "macOS 14 or later" to `trustLine`.
2. **The first screen no longer says "Markdown in your repository"**, so the
   developer takes Atlas for a hosted service. Answer: the Codebase body says
   it inside the 1440×900 first view (criterion 8) and the network line says
   "No Atlas backend"; probe: criterion 1's reader.
3. **A cut removed something a reader needed** (the caveat in Morkes and
   Nielsen): the Harness detail, contribution links, the organization screens.
   Answer: each has a home (a screens tab, GitHub, the app); probe: count
   questions asking for them over 14 days; the third repeat moves it back.

## Later

1. **A guide chapter on organization folders**, holding the dropped Today,
   Map, Flow, Measures and Deliverables points, then a link from its section:
   next when an engineer who works at customers asks how to begin.
2. **The Moru playground entry off the Overview** (decision 984fb946): next if
   criterion 1's reader still calls the page crowded.
3. **Screens narrowed to Harness, Merged and Git** (decision 329aa9df): next
   when its falsifier fires, most readers pressing no tab.

## Owner question

None. The lead brought the owner's complaint and the marketer's targets; this
spec keeps every standing decision but the Harness film's place, which the
brief asked to drop. Reverse by restoring the removed keys and components
from the commit before.

## Revisions

- 2026-12-14: first draft.
- 2026-12-14: built. Decision aa4ed384 records the film's removal. `source.readOn`
  names one count now that forks left; the fork count also left
  `pnpm download:repo-facts`. The Overview names no version, so the unpublished
  version case has no subject here; `DownloadFilesPage.test.tsx` already pins
  `/download`'s unpublished release line. The first screen's prose limit is
  71, not 70: the Copy table's H1, lead and network line hold 59 words and the
  unchanged trust line 12; the copy stands as written.
- 2026-12-19: status set to historical. Built 2026-12-14 (decision aa4ed384 records the film's removal).
