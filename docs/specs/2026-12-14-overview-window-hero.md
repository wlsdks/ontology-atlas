---
title: Overview Window Hero
doc_type: spec
status: superseded
superseded_by: [docs/specs/2026-12-14-overview-legible.md]
area: product
date: 2026-12-14
decisions: []
---

# Overview Window Hero

## Person and moment

A developer who hands changes to Claude Code or Codex opens `/{locale}/overview/`
in the minute after the agent says "done" (decision 1c8b10e1). The page should
leave them with one sentence: after the agent's commits, Atlas marks the concepts
whose code changed, so they recheck those, not the whole diff. It should also
leave them with the app downloaded. The forward deployed engineer gets one row
lower down.

Observed: only the owner, who rejected the page outright on 2026-12-14. Nobody
has been watched reading it (1c8b10e1's walk was waived), so criterion 1 records
one. The design-reviewer's diagnosis, from the lead's captures
(`scratchpad/overview-redesign/en-1440-*.png`, `en-390-*.png`): a text-only
first screen where the eye lands on the white Download button; about seven
visual languages; one idea told five times; the controls twice; headings sized
against importance; 250px holes; the mascot in four places; captures 340px wide
at 390, so UI text is about 4px.

## Today

- **Page** (`DownloadPage.tsx:64-94`): hero with two doors; demo, Moru game,
  screens; start, open source, FAQ; closing; footer: nine 1440×900 screens,
  eleven at 390×844 (`en-1440-00..08.png`, `en-390-00..10.png`). The hero
  (`hero/HeroSection.tsx:40-93`) is text and controls, then `ModeDoors`
  (`hero/ModeDoors.tsx:24-48`), whose 630×489 crops draw at no less than 0.8
  (`overview-doors.spec.ts:6-8`) and play a change once in view (`door-motion.ts`).
- **A swap worth moving**: the screens stage's `TabBar` crossfades one capture in
  place, every panel mounted (`ScreensStage.tsx:60-172`, `useSurfaceSwap` `:67`).
- **Closing** (`ClosingSection.tsx:38-67`): an H2 at `text-hero-lg`, the controls
  again, `ClosingMap`, `ClosingContact` (a mascot sprite); `SiteFooter.tsx:74-76`
  adds the pause toggle (47a68bab).
- **Sizes**: the gutter is 200px from 1440, a 1040px column
  (`app/styles/tokens.css:400-409`); the app's smallest window is 1040×720
  (`src-tauri/tauri.conf.json:24-25`); app body text is 13px (`tokens.css:652`).
- **Captures** (`scripts/download/capture-gateway-screens.mjs`): 1336×860 CSS at
  scale 2 (`:52`), this repository's `docs/ontology` under `/work/ontology-atlas`.
  `hero-map` opens Meaning write safety, whose panel says `write_checkpoint.rs`
  changed after the document (`:160-175`); `git` and `start-map` exist in ko and
  en (`:130`, `:200`); `start-map` shows amber rings, "N stale" per domain and
  *Evidence needs rechecking*. The bridge answers `pick_vault_directory`
  (`gateway-capture/native-bridge.mjs:30`). `README.md:64-72` shows `projects`,
  `library`, `harness`, `changes`, `git`.
- **Facts the copy names**: `BuildFromCodeConfirmDialog.tsx:38,64-70` asks
  *Create the ontology folder inside this code folder?* over the full path;
  `docs/guide/trust.md:55-73` lists every outbound path; *Check for updates
  automatically*, *Outbound transfers* and *Ask before every write* are
  `settingsAbout.json:10`, `settingsPrivacy.json:4`, `settings.json:225`.
- **Other readers of `download.json`**: `gateway-entry-fallback.tsx:26,34`
  (`eyebrow`, `hero.lead`); `build-og-cards.mjs:57-59`; `desktop-smoke.mjs:56-59`
  (`screens.title`); `check-hosted-download-surface.mjs:275-289`;
  `locale-vocabulary.mjs:154-155` (`screens.caption.*`).
- **Old anchors** `/download#faq`, `#screens`, `#demo`, `#source`, `#start`,
  `#build` forward to those sections, and the page carries the FAQ's JSON-LD
  (`docs/features/download.md:28-29,77-79`). The FAQ has no decision of its own;
  d568e02b's page order placed it.

## Patterns that already worked

- **The product window as the hero** (zed.dev, `ref-zed-1440-0.png`): the
  product is seen before any claim. Fails when the capture is too small to read.
  Borrowed: the window, the download bar on it, a list swapping one capture.
- **One window, one sentence, two buttons** (ghostty.org, `ref-ghostty-1440-0.png`):
  one focal point. Fails when the window cannot show the context. New in Atlas:
  the window's own panel says why a concept is marked.
- **Attention above the fold** (Fessenden, nngroup.com/articles/scrolling-and-attention/,
  2018): 57% of viewing time goes to the first screenful, 74% to the first two.
  Borrowed: the proof and the download both sit in the first 1440×900 view.
- **Panels that move only when asked** (Nielsen Norman Group,
  nngroup.com/articles/auto-forwarding/, 2013): readers miss or resent
  auto-advancing panels, but read the ones they advance themselves. WCAG 2.2.2
  asks for a pause only for motion that starts by itself. Borrowed: the capture
  swaps only on a press, so the page needs no pause control.

## Problem and alternatives

Ranked by value to the developer against cost: (1) no proof on the first
screen, where most attention goes; (2) phone captures nobody can read; (3) five
retellings in seven visual languages; (4) the download twice and headings
against importance; (5) the mascot and game competing with the claim. Fixing (1)
alone leaves (3) to bury it, so this slice rebuilds the page; undo and phone
crops come next (Later).

- **A. Status quo** (aa4ed384's copy cut): the owner rejected it.
- **B. The window is the hero (chosen)**: one picture proves the claim, and the
  page is about 3,000px.
- **C. Replace only the hero**: cheaper, but it keeps 3 and 5, which the owner
  rejected along with the hero.
- **D. The 36-second film as the hero**: it moves by itself and needs a pause
  control. Nothing in it can be read at a glance, and every locale adds a video.

Drifts from B as handed over: the window is about 1060px at 1440×900, not 1240,
so the download stays in the first view (it reaches 1240 on taller screens); the
page is about 3,000px, not 2,500, because a legible hero alone takes 900; the
organization picture is 504px, not 480, today's 0.8 legibility floor; the phone
crop is the concept's panel, the one 342px region whose words say why it is
marked; the lead and network line leave the first screen for the table.

Removed, and the decisions this overturns (the lead records one fragment):

| Removed | Decision | Where what carried goes |
|---|---|---|
| Moru game | 1b68d199, d2502059; d568e02b's page order | Loop rows 1-3 |
| Moru at the closing, playground entry | 984fb946 on the website; 0c200719, acd9f35c stand in the app | None |
| Screens stage | 329aa9df; its swap moves to the loop | README keeps the captures |
| Three start steps | 3b999f58's steps half | Loop row 4; `/guide` holds setup |
| Demo film, `#demo` | 49f56c20; 1baf33c8's `#demo` | None; its files go when unused |
| FAQ and FAQPage JSON-LD | d568e02b's "questions" | The table and loop rows; requirements on `/download` |
| Open source section | c5fa907d | Trust line (MIT); GitHub in the nav |
| Closing map, pause toggle | 47a68bab; 8f761cc3 narrowed: no motion graphic on `/overview` | None |
| Two doors | d2752fdd; 1c8b10e1's headline stands | One organization row |

## Flow

1. When the developer opens `/en/overview/` at 1440×900, Atlas shows the two-line
   H1 and its lead over one app window. The window shows the Map of this repository, with
   concepts ringed amber and the Meaning write safety panel open. Its bottom bar
   holds the caption, the download controls, the trust line and *All files and checksums*.
2. When they scroll, the loop block lists four rows beside one capture, with
   *A commit lands* selected.
3. When they press a row, or reach it with the arrow keys, its capture crossfades
   in place over about 240ms (`MOTION.settle`). The crossfade is opacity only, so it
   stays under reduced motion.
4. After the loop come the organization row, *What leaves your computer*, and a
   closing that offers the download controls once more.
5. When the page offers no file for this computer (a phone, an Intel Mac, or Linux
   before it ships), the bar leads with *See a sample map*. *All files and
   checksums* opens `/download`, which names what such a computer can do instead.
6. When a picture fails to load, its frame keeps its size and shows the alt text,
   and every sentence around it stays.
7. When the agent has not committed yet, or committed code and concept together,
   the map marks nothing; row 2 says marks follow commits, so the page never
   promises a mark per agent run.
8. When an old link names a removed section, the boot script forwards it:
   `#faq` to `#leaves`; `#screens`, `#demo`, `#build` and `#start` to `#loop`;
   `#source` to the top.

## States

| State | Web | macOS app |
|---|---|---|
| Release published, Mac visitor | Bar: `primaryCtaPublished` with size, `heroWindowsCta`, `sampleCta`; `trustLine`; `heroAllFiles` | Out of scope — the app never renders `/overview` |
| Nothing published | Bar: `sampleCta`, `githubCta`; `trustLine` | Out of scope — as above |
| Windows visitor | `windowsDownloadCta` leads; `trustLineWindows`; Mac second | Out of scope — as above |
| Linux visitor | `heroLinuxCta` once shipped, else `sampleCta`; `trustLineLinux` | Out of scope — as above |
| Phone visitor, 390 | H1 and lead; `hero-window-narrow` at 1:1; bar below with `sampleCta` and `trustLineHandheld`; loop rows as a plain list with nothing to choose, and the organization row as text, without their pictures | Out of scope — as above |
| Picture fails | Frame keeps its size; alt shown; bar and text stay | Out of scope — as above |
| Scripts off | Prerendered: hero, all four rows' text, row 1's capture, table, closing | Out of scope — as above |
| Reduced motion | Same page; the swap crossfades, opacity only, over `--motion-settle` | Out of scope — as above |

## Copy

Every key below changes in `messages/{en,ko,ja,zh}/download.json`. The Korean is in
the pull request, and the builder translates ja and zh. Unchanged: `hero.titleLine1/2`,
`trustLineWindows/Handheld/Linux`, the control labels, `heroAllFiles`, `closingTitle`,
`doors.fde.title/alt/caption`, `eyebrow`, `files.*`, `tabs.*`. **Removed in all four locales**:
`hero.network`, `doors.code`, `doors.fde.cue`, `doors.replay`, `demoHeading`,
`demoPlay`, `demoExpand`, `demoProvisionalNote`, `acpUserLabel`, `start`,
`screens`, `source`, `build`, `motion`, `faq`, `playground`.

| Key | Where | English |
|---|---|---|
| `hero.lead` | under the H1 | After it commits, Atlas rings each concept whose code changed on a Markdown map in your repository, so you recheck those, not the whole diff. |
| `trustLine` | bar | Free and open source (MIT) · No sign-up · Mac app checked by Apple for malware |
| `hero.window.caption` | bar, first | Atlas on its own repository |
| `hero.window.alt` | hero picture | The Atlas map of this repository. Concepts whose code was committed after their documents were written are ringed amber. Meaning write safety is open, and its panel says write_checkpoint.rs changed after the document was written. |
| `hero.window.narrowAlt` | hero at 390 | The panel of the Meaning write safety concept: its definition, its code file, and a note that write_checkpoint.rs changed after the document was written. |
| `loop.title` | H2 | After your agent commits |
| `loop.listLabel` | tab list name | Steps after a commit |
| `loop.rows.commit.title` / `.body` | row 1 | A commit lands / Claude Code or Codex commits as it already does. Atlas reads the Git history and names the concepts each commit changed. |
| `loop.rows.commit.alt` | capture | The Git screen in Atlas: this repository's commits, each listed by the concepts it changed. |
| `loop.rows.marks.title` / `.body` | row 2 | The map marks those concepts / A concept whose code was committed after its document is ringed amber, so you recheck those, not the whole diff. Uncommitted edits mark nothing. A line on the map is a declared relationship, not proof of runtime impact. |
| `loop.rows.marks.alt` | capture | The whole map of this repository, with concepts ringed amber where the evidence needs rechecking and a count under each domain. |
| `loop.rows.file.title` / `.body` | row 3 | Open the concept's Markdown / Each concept is one Markdown file in your repository: what that part of the code does, why, and what depends on it. You review every change to it as a diff. |
| `loop.rows.file.alt` | capture | The Meaning write safety concept open as its Markdown file in Atlas, with its frontmatter and text. |
| `loop.rows.write.title` / `.body` | row 4 | See the path before a write / Before it creates the map, Atlas shows the full path of the folder. Undo takes back an agent's change to the map; turn on Ask before every write in Settings to approve each one first. |
| `loop.rows.write.alt` | capture | Atlas asking whether to create the ontology folder inside a code folder, with the full path and a Create button. |
| `doors.fde.body` | organization row | See where a customer's documents and what people told you disagree. Your coding agent turns both into claims, each marked written, said or seen, with its date and exact words. No code is read. |
| `leaves.title` | H2 | What leaves your computer |
| `leaves.columns.what` / `.where` | table head | What / Where it goes |
| `leaves.rows.map.what` / `.where` | row 1 | Your map / Nowhere. It is Markdown in your repository, on this computer. Atlas has no account and no backend of its own. |
| `leaves.rows.agent.what` / `.where` | row 2 | What your coding agent reads / The agent's own provider, as when you code with it. Building the map counts toward that agent's usage. Atlas does not see this traffic. |
| `leaves.rows.update.what` / `.where` | row 3 | The update check / ontologyatlas.com, automatically, to ask whether a newer version exists. Turn off Check for updates automatically in Settings › About. |
| `leaves.rows.pressed.what` / `.where` | row 4 | Downloads, model calls, Git push / Only when you press them. Settings › Privacy · data › Outbound transfers lists each one. |
| `leaves.rows.site.what` / `.where` | row 5 | This website / Loads only its own files and opens no folder on your computer. |
| `leaves.more` | under the table | <guide>Data, privacy and safety</guide> lists every path and what it sends. |

## Pictures

All pictures are dark, shot at device scale 2 by `pnpm gateway:capture`, in ko and en.
Other locales get en, and the organization picture stays en only.

| File | Where | State |
|---|---|---|
| `hero-window.<l>.webp` (new) | hero, 1240×720 CSS | `/topology/?e2e=1` on this repository as it stands. The concept list is folded and `selectOnRestingMap` opens `capability:meaning-write-safety`. The run fails unless the frame holds at least two amber-ringed concepts and the panel's "changed after this document was written" line. |
| `hero-window-narrow.<l>.webp` (new) | hero below 768px | A 342×400 CSS clip of the same shot holding the panel's kind line, title, definition, code line and "changed after" line whole. The run fails otherwise. |
| `git.<l>.webp` (kept) | row 1 | As captured today |
| `start-map.<l>.webp` (kept) | row 2 | As captured today |
| `concept-file.<l>.webp` (new) | row 3, 1336×860 | `/docs` with `capabilities/meaning-write-safety.md` open, its frontmatter and first paragraph visible |
| `start-path.<l>.webp` (new) | row 4, 1336×860 | First run with **Code** pressed. The picker is answered with a fake code folder that holds code and no ontology folder, and `build-from-code-confirm` shows its question and path. |
| `organization-map.en.webp` (kept) | organization row, 504px wide (0.8 of its crop) | As captured today |

Leaving `public/gateway/` and the script: `map*`, `organization-map-before`,
`start-folder`, `start-mcp`, `automations`, `door-pieces.json`. `harness`, `library`,
`projects` and `changes` stay for the README.

**Layout.** The window is at most 1240px wide, breaking out of the 1040px column; its height
is capped so the bar ends inside the first view (at 1440×900 about 1060px wide,
0.86 of its capture). Then: about 300px of rows beside a 900px capture; the
organization title and body beside its 504px picture; a two-column hairline
table; one H2 with the controls. One ramp: H1 `text-hero-lg`, every H2
`text-display`, row titles `text-title`. Pictures get a 1px border, no drawn
title bar, glow or gradient.

## Edge cases

- **Counts**: 4 rows, 5 table rows, 1 window. The amber count in the hero is
  whatever this repository holds on capture day (`start-map.en.webp` holds 20).
- **Longest strings**: in ko and ja the bar (`trustLineLinux` with `heroAllFiles`)
  may wrap to two lines; criterion 2 still holds it in the first view.
- **Hangul**: `ko` gets Korean captures; every line uses `break-keep`.
- **First run, moved folder, two edits, offline**: the page opens no folder,
  takes no input and writes nothing; a missing picture follows flow step 6.
- **A 1440×700 window**: the cap stops at 0.8 of the capture, and the bar falls
  below the first view.

## Out of scope

- The H1's words: 1c8b10e1 holds them, and the owner rejected the layout, not the claim.
- `/download`, `/guide`, the nav and the colophon: they hold what moved.
- A capture of undo: it needs an agent turn that the capture bridge cannot fake yet (Later 1).
- Motion inside the window: 8f761cc3's real-UI motion is narrowed here, not banned (Later 3).

## Acceptance criteria

1. **The moment, walked.** A developer who uses a coding agent, new to Atlas,
   reads the first 1440×900 screen for 30 seconds and says what Atlas marks and
   when; fails on "it marks my edits right away" or no answer. `pnpm ui:look`
   captures (en, ko; 1440×900, 390×844; before, after) go with the pull request.
2. **First view.** At 1440×900 in en, ko, ja and zh, the H1 is at most two
   lines, the hero picture renders at no less than 0.8 of 1240×720 wide, showing
   at least 0.92 of its height, and the whole bar is above 900px.
   `tests/e2e/gateway/overview-window.spec.ts` (new, replacing `overview-doors.spec.ts`).
3. **Length and words.** At 1440×900 the en document is at most 3,000px tall, and
   `<main>` holds at most 475 word tokens, counted as today. Checked in
   `overview-window.spec.ts` and `site-prerender.spec.ts`.
4. **Claims survive.** The page holds the visitor's `trustLine*` once, in the
   bar; `windowsUnsignedShort` whenever Windows is published; every
   `leaves.rows.*`; `loop.rows.marks.body` (declared relationship) and
   `loop.rows.write.body` (path, undo). No `download.json` string ties a mark to
   an agent "run". `DownloadPage.test.tsx`, rewritten;
   `check-hosted-download-surface.mjs`, its needles `loop.title`, `leaves.title`,
   `trustLine` and `leaves.rows.map.where`.
5. **One visual language.** `<main>` contains none of these: `build-with-moru` markup,
   a `canvas`, a `video`, a `/brand/mascot-*` image, FAQPage JSON-LD, the pause toggle,
   `gateway-doors`. Under reduced motion no animation starts until a row is
   pressed, and the pressed swap still crossfades. Checked in
   `DownloadPage.test.tsx` and `download-still.spec.ts`.
6. **Swap.** Pressing row 3 shows `concept-file` and marks row 3 selected, and the
   arrow keys move between rows. With scripts off, the HTML holds row 1's capture
   and all four bodies. Checked in `LoopStage.test.tsx`, adapted from
   `ScreensStage.test.tsx`.
7. **Phone legibility.** At 390×844 the hero shows `hero-window-narrow` at 1:1,
   so app text renders at its own size and none below 11px; no other `<img>` in
   `<main>` renders below 0.8 of its capture's CSS size; `sampleCta` is on the
   first screen. `overview-window.spec.ts`.
8. **Recovery.** When `hero-window.en.webp` answers 404, the frame keeps its
   height within 1px, the alt is its accessible name, and the bar still works.
   `/download#faq` and `/overview#faq` land on `#leaves`. On an unsupported computer, `heroAllFiles`
   opens `/download`. Checked in `overview-window.spec.ts` and
   `web-surface-smoke.spec.ts`.

Leaving with their code: the tests of every removed component, `lib/moru-play/`,
`door-motion`, and `start-stage`, `demo-clip-locale`, `moru-download-hero` specs
(also off `tests/e2e/website-specs.ts`). Re-pointed: `desktop-smoke.mjs:56-59`,
`locale-vocabulary.mjs:154-155`, `gateway-capture.test.mjs`,
`download-scroll-budget.spec.ts`; `docs/features/download.md` follows the page.

## Risks

1. **The window reads as a mock-up, not the product.** Answer: it is a real
   capture with real concept names, carries the label `hero.window.caption`, and
   has no drawn chrome. Probe: criterion 1's reader is asked whether it is the real app.
2. **With the film and the game gone, the page feels flat**, which is 8f761cc3's
   falsifier. Answer: the swap from row 1 to row 2 shows that change, pressed by
   the visitor. Probe: if macOS DMG downloads in the 14 days after deploy fall more
   than 30% below the 14 days before, Later 3 reopens.
3. **The amber count on capture day undercuts the claim**: 20 looks like a mess,
   and 0 shows nothing. Answer: the capture fails below two marks in the frame,
   and the open panel explains one mark, so the count is never the claim. Probe:
   criterion 1's reader says what the amber ring means.

## Later

1. **A capture of undo for row 4**: the app's *Changed this conversation* card with
   *Undo all*. Next when the capture bridge can replay an agent turn.
2. **Phone crops for the four loop rows**: next if a recorded phone walk shows
   visitors reading past the hero.
3. **The commit-lands motion inside the window**, built from the existing door
   pieces. Next if Risk 2's probe fires.
4. **A guide chapter on organization folders**, linked from its row. Next when an
   engineer who works at customers asks how to begin.

## Owner question

None. The owner delegated the direction and the lead chose B. B narrows
8f761cc3's motion wish; the pressed swap answers part of it and Later 3 the
rest. Reverse by reverting the merge.

## Revisions

- 2026-12-14: first draft.
- 2026-12-14: built (decision d2d85604). Drifts, each for the reason given:
  the loop's capture draws about 804px wide at 1440, not 900, so the loop
  keeps the page's one left edge and bleeds only to the right margin; the
  headline wraps to the window's width, not the column's; the hero's two
  pictures are two `img` elements, one per breakpoint, so each has its own
  alt; the loop is a radio group (`useRovingRadioGroup`), as the lint asks of
  a hand-built selector; `concept-file` is shot in the editor's Edit mode,
  because Preview folds the frontmatter; `start-path` is shot on a stand-in
  code folder, `/work/checkout-service`; the map's test probe now reports a
  node's `stale` flag so the capture can count amber marks (13 on capture
  day); the closing carries the download without the trust line, which the
  hero's bar already says once; a phone shows the headline on four lines.
  The Korean hero panel shows the concept's definition in English, as the app
  does for a vault that has none in Korean. Removed with the sections: the
  page's motion pause and its shared `MotionToggle`, the set-down motion
  primitive, the star-count generator (`download:repo-facts`), and the
  chapter gap tokens.
- 2026-12-14: review round. The loop's chosen row is its own surface and
  border with its title at full ink, not a left rail (DESIGN-SYSTEM's no
  left-edge selection stripe), and below `md` the rows are a plain list. The
  loop's capture, the organization picture and the table end at the window's
  right edge, and the H1 stands on the column's left edge with every H2; the
  window is never narrower than the column, so at 1440×900 it is the column,
  1040px. `hero.lead` returns under the H1, so the hero picture crops its
  empty top and bottom margins (at least 0.92 of its height stays) rather
  than drawing below 0.8; the bar ends at 896px. The loop's rows are 16rem
  beside a 768px capture. The organization caption moves under its body,
  centred against the picture. The crossfade stays under reduced motion, as
  DESIGN-SYSTEM's opacity-only rule asks; Flow 3 and the States row said
  instant. Copy: `hero.lead`, `trustLine`, `loop.rows.write.body` and
  `doors.fde.body`; the word budget rises by the lead's 25 words.
- 2026-12-14: the owner found the built page "weird". The download, trust line
  and *All files and checksums* move from a bar inside the window to under the
  lead, so the window reads as a capture, not as app chrome, and a phone meets
  the download before the panel's cut. Criterion 2 now asks that the H1 is at
  most two lines, that the download and its trust line end above 900px, and
  that the window starts in the top half of the first view at no less than 0.8
  of 1240 wide, still keeping 0.92 of its height. The loop's four rows become
  four equal-height numbered cards over a capture as wide as the window (0.84
  of its size, up from 0.57, where its words could not be read), so criterion
  3's cap rises to 3,500px. The organization row becomes one panel whose
  picture runs out of its bottom right corner, its caption at the panel's foot.
- 2026-12-14: the owner found the whitespace and proportions off, the first
  screen weak, and no motion graphic. The narrowing "no motion graphic on
  /overview" (8f761cc3) is overturned by decision 812b3906: the window plays once what follows a commit, over the two captures
  and facts measured with them, with steps that replay a beat, a pause
  control and a still last frame under reduced motion; criterion 5 now
  allows that play and its control and nothing else. The H1 stands beside
  the download at 48px from 1440 (34px narrower and in Japanese), so
  criterion 2 lets Japanese take three lines. The window is the column
  (1040px at 1440, 0.84 of the capture). Criterion 6's swap gives way to a
  2×2 grid of crops with nothing to choose. The organization row drops its
  panel; every H2 below the hero is `text-hero` at the signature weight;
  the gap between parts is 120px from `lg`. The capture is 1240×664, so the
  whole window fits a 900px first view uncropped, and the Overview's column
  stops at 1240px from there.
