---
title: Overview Developer First
doc_type: spec
status: historical
area: product
date: 2026-12-13
decisions: [1c8b10e1-3dc3-4905-b086-b50f9484c91a]
supersedes: [docs/specs/2026-12-12-overview-two-modes.md]
---

# Overview Developer First

## Person and moment

A developer who hands changes to Claude Code or Codex on a repository they own
reaches `/{locale}/overview/` right after an agent reported "done" and they
could not tell what it changed. Within the first screen they must learn that
Atlas shows which parts of their code the agent touched, on a map they and the
agent keep. Second, an engineer placed inside a customer's organization must
still find, by scrolling, a section that names their folder.

**For whom, remembered for what.** For that developer; Atlas is remembered for
"after the agent says done, I know what to recheck". The words are the
`marketer`'s and the product-planner's converged answer (2026-12-13, owner
delegated). No visitor of either kind has been watched; criterion 1 records one.

## Today

- **H1** is the two-mode headline "One Markdown folder, / kept by you and your
  coding agents." (`messages/en/download.json:21-22`), rendered as one heading
  (`src/views/download/ui/hero/HeroSection.tsx:46-57`).
- **Two equal doors** form a list named `doors.label`
  (`src/views/download/ui/hero/ModeDoors.tsx:24-62`): title, "For …" line,
  figure (cue, picture, caption, Replay), body, three points; from 64rem a
  two-column subgrid, 2rem gap (`app/styles/gateway.css:31-57`). The column is
  1040px at 1440 and 890 at 1024 (`app/styles/tokens.css:407`), so each picture
  draws 504px (0.8 of its 630px crop) at 1440 and 429 at 1024; the floor is
  tested at 1440 only (`tests/e2e/gateway/overview-doors.spec.ts:45-52`). The
  picture is 1260×978 pixels (`src/views/download/model/gateway-screens.ts:47`),
  sharp up to 630 CSS px on a 2× screen.
- **Motion**: each figure plays once when 35% of it is in view
  (`src/views/download/ui/hero/use-door-playback.ts:16`, `:46-59`); FDE waits
  for its own view and no less than two choreography steps after Codebase began
  (`src/views/download/model/door-motion.ts:79-96`).
- **The recheck mark** follows commits: a concept is stale when a file it cites
  changed after its document did, by commit time
  (`src/shared/lib/git/evidence-states.ts:46-49`).
- **After the doors** the facts strip, then `#demo`
  (`HeroSection.tsx:98-108`, `src/views/download/ui/DownloadPage.tsx:65-78`).
- **Metadata**: `/overview` and the browser `/` take `metadata.homeTitle`
  and `descriptions.home` (`src/app/routes/$locale/_site/overview.tsx:13-14`,
  `src/app/routes/$locale/_app/index.tsx:13-14`), both about code and coding
  agents (`messages/en/metadata.json:4`, `:18`).

## Patterns that already worked

1. **One default audience, the other a plainly labelled section.** Sherwin,
   "Audience-Based Navigation: 5 Reasons to Avoid It", NN/g, 2015
   (https://www.nngroup.com/articles/audience-based-navigation/): an entry
   split by audience fails when visitors must first classify themselves.
   Borrowed: no sorting on the first screen; the second audience gets a section
   whose title names them. New: the title names the folder, then the job.
2. **Core product first, companions as same-shaped sections below.** Obsidian
   homepage (https://obsidian.md/, read 2026-12-12): the app, then Sync and
   Publish, each with a product image. Fails when companions sit too low to be
   read. Borrowed: the FDE section keeps the Codebase shape and a real picture.
   New: it sits directly under the developer's section, before any demo.
3. **The templated look as a failure mode.** Krebs, "Scoring Show HN
   submissions for AI design patterns", 2026
   (https://www.adriankrebs.ch/blog/design-slop/): icon-topped equal cards read
   as machine-made. Borrowed: sections are a capture and text, no icon or pill.

## Problem and alternatives

Ranked by value to the visitor against cost: (1) the H1 describes a format
("one Markdown folder") instead of the state the developer wants after an
agent's run, so the larger group leaves without a reason to install; (2) the
equal doors make every visitor classify themselves and cap both pictures at
the legibility floor, under it at 1024; (3) the FDE person must now scroll;
this slice pays (3) to fix (1) and (2). Metadata needs nothing (below).

| Option | Value | Usability | Feasibility | Local-first fit |
|---|---|---|---|---|
| A. Status quo: one headline, two equal doors (d2752fdd) | both people on the first screen | self-sorting; pictures at or under the floor | done | unchanged |
| B. Developer headline, equal doors kept | concrete first line | headline contradicts the FDE door beside it; floor problem stays | strings only | unchanged |
| C. Developer headline, Codebase section, FDE section below (chosen) | concrete claim proven by the picture under it | no sorting; pictures at 0.8 to 1.0 of crop | strings, one layout | unchanged |
| D. FDE on its own page | each page one person | a second front door | needs a route; decided against | unchanged |

**Chosen: C.** A asks every visitor to sort themselves before reading a claim.
B states a code-only headline over an organization door. D adds a route.

**Prior**: overturns in part d2752fdd: its headline, lead and two equal doors;
its captures, FDE copy, network line, FAQ line and route stand. 4a783c06 stands.
**Dissent**: the FDE person loses first-screen presence; the owner chose equal
doors one day earlier.
**Falsifier**: criterion 1's walk fails, or macOS DMG downloads over the 14 days
after deploy fall below the 14 days before. Reopen an FDE first screen when
4a783c06's week-two test passes.

## Flow

1. When a developer opens the Overview, Atlas shows the H1, the lead and the
   network line beside their platform's download controls, and under them the
   Codebase section with the top of its recheck picture in the first view.
2. When the Codebase picture comes into view, it plays its change once (a
   commit changes `write_checkpoint.rs`, the concept is marked for a recheck)
   and offers Replay.
3. When the visitor scrolls on, Atlas shows the FDE section titled "An
   organization folder, for forward deployed engineers", and its picture plays
   once when it comes into view; then the facts strip and `#demo`.
4. When a phone visitor arrives, the H1 and the first action stay on the first
   screen and both sections stack: title, body, picture, points.
5. When a picture fails to load, its frame keeps its size, its alt text and
   caption read, and the section's text is unchanged.

**Layout.** From 64rem each section is one row: title, body and points on the
left at `--gateway-origin`, the figure (cue, picture, caption, Replay) on the
right, drawn 504 to 630 CSS px wide; the text takes the rest (at least 330px at
1024). Below 64rem one column. A row, not text above a picture: the real object
is drawn "at the largest useful scale" (`docs/DESIGN-SYSTEM.md:53`), 630px for
a 2× capture; full width would upscale it and push its top below 900px at
1440, and a capped picture under the text piles into the left corner of a wide
screen. Text on the left keeps every heading on the one origin
(`docs/DESIGN-SYSTEM.md:179`). The two `<li>` become two `<section>`s labelled
by their `<h2>`: the sections are no longer peers to choose between.

## States

| State | Website | macOS app |
|---|---|---|
| Mac, Windows x64, Linux x64 with or without an asset, Arm Linux | hero controls as today; Codebase then FDE sections | Out of scope — the app never shows the Overview |
| Phone or Android tablet | `sampleCta` leads as today; sections stacked, Codebase first | Out of scope — same |
| Scripts off | prerendered: both sections, after pictures, cues and captions; no before layer | Out of scope — same |
| Reduced motion or page motion paused | both pictures show their end state; no Replay | Out of scope — same |
| FDE picture not yet in view | at rest until 35% is in view; Codebase has already played | Out of scope — same |
| Picture fails to load | frame keeps its aspect; `doors.*.alt` and `doors.*.caption` read | Out of scope — same |
| ko, ja, zh page | code picture in ko for ko, en otherwise; FDE picture and caption in English as today | Out of scope — same |
| Text zoom 200% | the row stacks before any line clips | Out of scope — same |

## Copy

Korean, Japanese and Chinese stay out of `docs/` (`pnpm docs:language`); the
Korean text travels in the pull request, and the building slice writes every
key below to `messages/{en,ko,ja,zh}/download.json`. Deleted in all four:
`doors.label`, `doors.code.for`, `doors.fde.for` (folded into the FDE title).
Every other `doors.*` key keeps its name and text, so reverting is a string swap.
`hero.network`, `metadata.homeTitle` and `metadata.descriptions.home` are
unchanged: title and description already lead with code and coding agents and
never named the organization folder; rewriting them buys no claim for four
locales of churn (reverse by editing the two keys).

| Key | Where | English |
|---|---|---|
| `hero.titleLine1` | H1, first sentence | Your coding agent says it's done. |
| `hero.titleLine2` | H1, second sentence | See which parts of your code its commits touched, on the map you both keep. |
| `hero.lead` | under the H1 | Know what to recheck after your coding agent's work. Once the agent's map is committed, Atlas marks each part whose code was committed again since. The map records what your code does and why, as Markdown files in your repository that you and your agent both read and edit. |
| `doors.fde.title` | FDE section `<h2>` | An organization folder, for forward deployed engineers |

## Edge cases

- **Count**: always two sections; their heights differ. Longest strings: the
  Korean `hero.lead` at 390 and `doors.fde.body` in the 1024 text column.
- **First run** is the default state; **offline**, a missing picture follows
  step 5; **Hangul input, moved folder, two edits**: none — the page has no
  field, opens no folder and writes nothing.

## Out of scope

- Moving the facts strip next to the download controls: it is not part of the
  claim; it stays after the FDE section.
- A first screen for the FDE person: reopened by the falsifier above.
- Rewriting `doors.code.*` or `doors.fde.body`/`points`: they still state what
  each folder holds; only their place changes.
- Recapturing either picture: both crops already show their change.

## Acceptance criteria

1. **The moment, captured.** Before deploy, a recorded walk on the PR: a
   developer who uses a coding agent, new to Atlas, says what Atlas shows after
   an agent's change; an engineer who works at customers finds the organization
   section and says what its folder holds. Fails on a wrong answer.
2. **Structure.** Given `/en/overview/`, the H1 is `hero.titleLine1` + `titleLine2`;
   two sections follow, each named by its `<h2>`, Codebase then
   `doors.fde.title`, each with an `img` with non-empty alt and a `figcaption`;
   no list named `doors.label`; no catalogue holds `doors.label` or `doors.*.for`.
   `src/views/download/ui/DownloadPage.test.tsx` (the equal-height check goes).
3. **First view.** At 1440×900 the H1 and the top 200px of the Codebase picture
   are inside the viewport, in en, ko, ja and zh. `tests/e2e/gateway/overview-doors.spec.ts`.
4. **Legible pictures.** At 1024, 1440 and 1920 wide each picture draws at
   ≥ 504 CSS px (0.8 × 630). `overview-doors.spec.ts`.
5. **Order.** The FDE `<h2>` sits below the Codebase picture's bottom edge and
   above `#demo`'s top, at 1440 and 390. `overview-doors.spec.ts` and the
   order test in `DownloadPage.test.tsx`.
6. **Phone.** At 390×844 the H1 and `gateway-hero-cta` end inside 844px, en and
   ko, ja and zh. `overview-doors.spec.ts`.
7. **Motion.** At 1440×900 Codebase plays on load; FDE stays `rest` until
   scrolled into view, then plays to `done` and offers Replay; reduced motion
   and scripts-off cases pass unchanged. `overview-doors.spec.ts`.
8. **Recovery.** Given the FDE picture answers 404, the FDE section keeps its
   height within 1px and shows its alt, title, points and caption; the
   Codebase section is unchanged. `overview-doors.spec.ts`.

## Risks

1. **The H1 claims "touched" but the mark needs a commit.** An agent that has
   not committed leaves no mark, and one that commits the code and its concept
   together leaves both current, so the developer reads the headline as false.
   The H1 says "its commits" and the lead starts the mark at the map's commit.
   Answer: the lead says "committed again"; probe: criterion 1's walk asks what
   Atlas shows, and a wrong "it shows my edits right away" is a fail.
2. **The FDE person never scrolls.** Answer: the section sits directly under
   the developer's, before the demo, titled with their job; probe: criterion
   1's second walker, timed from page open to the section.
3. **Developers download no more.** Probe: macOS DMG downloads for the 14 days
   after deploy against the 14 days before; at these counts the walk decides.

## Later

1. **An FDE first screen**, when decision 4a783c06's week-two test passes on
   the owner's engagement folder.
2. **FDE steps in `#start`**, when the first FDE visitor asks how to begin.
3. **A Korean organization sample** for the ko FDE picture.

## Owner question

None. The owner delegated the choice on 2026-12-13; the `product-planner` and the
`marketer` converged on it. Reverse by restoring the d2752fdd strings and
`ModeDoors`'s subgrid.

## Revisions

- 2026-12-13: first draft.
- 2026-12-13: decision 1c8b10e1 recorded. Built as specified, with the picture
  column at 60% of the page column, held between 504 and 630px, so the text
  keeps about 300px at 1024; the points align to the top of their row.
- 2026-12-13: review. The H1 says "its commits touched" and the lead "once the
  agent's map is committed", since the mark compares commit times; Risk 1 adds
  the agent that commits code and concept together. Japanese was shortened
  after its call to action fell below 844px at 390; criteria 3 and 6 now cover
  all four locales. The link-preview cards wrap the second line to two rows.
- 2026-12-14: the owner waived criterion 1's recorded walk, so the page deploys
  without it. The 14-day download comparison stands and now decides alone. The
  Japanese card breaks its headline between phrases, as the page does.
- 2026-12-19: status set to historical. Built as specified (decision 1c8b10e1); the Overview has since moved on in overview-legible and overview-copy-cut.
