---
title: Overview Legible
doc_type: spec
status: current
area: product
date: 2026-12-14
decisions: [b34ee519-33ac-4804-bb6d-dcd05676a81e]
---

# Overview Legible

## Person and moment

The reader is `2026-12-14-overview-window-hero.md`'s developer: the agent said "done". The first screen must leave one
thought, *fourteen files changed, and there are three features to check*, and one feeling, relief that the list is short.
Observed: only the owner, 2026-12-14, translated: "What I want to improve is the Overview." No visitor has been watched.

## Today

- The hero starts under a veil and ends on a dimmed map, as shipped at 477e26600e.
- Its concepts are Atlas's own internals: *Meaning write safety*, *MCP tool server*. A stranger knows none of them.
- Four captures restate the hero, and the organization picture is English on every page. The Korean page is 3,455px tall and
  never says where the map comes from.

## Problem and alternatives

The cause is not only darkness: the proof uses words a stranger cannot check and never shows the pile it replaces. Pattern
borrowed: a before and after in one frame, each side with a count so neither needs explaining (assumption, no source read).

- **Chosen**: one frame of the online store sample, a commit's fourteen files left, its three marked features on the map right.
- **Lost**: the *To recheck* list beside the headline (any to-do list until the map arrives); today's page, brightened (the
  words on the map would still be Atlas's own).

Overturned: 812b3906 (the 6.5s play); the rest of d2d85604 (own-repository window, four crops, organization picture); and the H1
of 8cdaec46, whose Korean the owner called odd. Its tagline, home title and README line stand, as does 320d9a63's trust line.

## Layout at 1440, about 2,240px

Column 1040px, section gaps 88px, H2 28/36px.

1. **Hero.** 44px above. H1 42/50px, two lines. Lead 17px, one line. Three 48px buttons, the visitor's file filled. Trust line.
   Then the frame, 1040×318, ending near y 690, with its caption under it:
   - Left 340px: count, commit subject, seven paths with line counts in 13px mono, then the rest as a number. A path that
     belongs to no feature is dimmer.
   - Right 700px: one 55px strip with the count and three 16px names, each with the amber ring; under it the map, undimmed.
2. **Open a marked feature.** Text 320px left, a 672×378 picture right: the app with *Refund Processing* open.
3. **Where the map comes from.** Three numbered text columns under a hairline, 40px apart.
4. **What leaves your computer.** Four rows with a 300px label column, then today's guide link (`leaves.more`).
5. **Start.** H2, one sentence, the three buttons. Footer.

**390**: buttons stacked full width; the frame stacks as the paths and the rest, the three names, then the map at its own size,
cut to the marked side. Section 2's picture shows only the open panel, so its text stays readable.

**Removed**: the play and its pause, the four loop tiles, the organization section. Undo, *Ask before every write* and this
website's own requests stay in `docs/guide/trust.md`; the builder checks that each is there first.

**Motion**: once, under 2.5s. The first painted frame is already readable: every listed path, the map undimmed, no rings. Then
each feature's paths brighten as its ring and name appear, and it holds. Reduced motion and scripts off show the last frame.

## Copy

Numbers are the example's. Other languages travel with the pull request. Buttons and every trust line keep today's strings.

| Where | English |
|---|---|
| H1 | The agent changed 14 files. / 3 features to check. |
| Lead | After each commit, your Atlas map marks the features whose code changed. Start with those. |
| Frame, left | 14 files changed · Commit: Refund part of an order · 7 more |
| Frame, right | 3 features to check · Refund Processing · Partial Cancellation · Coupon Redemption |
| Caption | Example: the code of a small online store. |
| 2, H2 | Open a marked feature to see which file changed. |
| 2, body | You also see what the feature does and which other features use it. |
| 2, note | Lines are relationships written in the documents. Atlas did not run the code to find them. |
| 3, H2 | The coding agent you already use builds the map. |
| 3, step 1 | **Open your code folder.** Atlas first shows where the map will be saved. No file is created until you press Create. |
| 3, step 2 | **Hand it to your agent.** Claude Code or Codex reads the code and writes a document for each feature. This counts toward your agent's usage. |
| 3, step 3 | **Commit as usual.** The map marks features whose code changed after their document was written. Uncommitted edits are not marked. |
| 4, H2 | What leaves your computer? |
| 4, Your map | Atlas does not upload it. It is saved as Markdown files in your repository. |
| 4, What your agent reads | It goes to the agent's own provider, as it does whenever you code with it. Atlas has no server that receives your code. |
| 4, Update check | Atlas asks ontologyatlas.com automatically whether a newer version exists. You can turn this off in Settings. |
| 4, Downloads, AI model calls, Git push | Only when you press them. |
| 5 | Start with one code folder. · No code? Atlas can also map a customer's organization from documents and interviews. |

**Numbers come from the capture record.** The frame's counts are computed from it. The H1 is typed text in each language, because
the share cards, the SEO check and the loading fallback read it raw; a test compares its two numbers with the record, so a new
example with other counts fails until the headline says them.

**The example must be real.** The capture run builds a small store repository (the sample's documents, code, one 14-file commit),
opens it in the app and records counts, paths, names and both pictures together. It fails unless the app itself marks exactly
the three features. The mock's panel is a drawing: the shipped one is the app's, with the app's own words.

## Edge cases and states

- No file for the visitor, or a phone: `sampleCta` leads, as today; the rest stay visible.
- A failed picture keeps its frame and alt; paths, counts and names are text, so the claim survives.
- ja and zh show the English pictures, so their strip prints the same English names. macOS app: Out of scope, it never renders this page.

## Acceptance criteria

1. Three developers new to Atlas see the first screen for five seconds; two must say "fewer things to check". Pull request.
2. At 1440×900, en and ko: buttons and whole frame end above 900px, the H1 is two lines, and every ringed name is whole, at least
   14px and 4.5:1. At 390 the buttons sit on the first screen. New `tests/e2e/gateway/overview-legible.spec.ts`.
3. The first painted frame shows every listed path and an undimmed map; reduced motion and scripts off show the last. Same file.
4. Changing the record's counts changes the frame, strip and "more", and fails the test until all four headlines say them.
   `DownloadPage.test.tsx`.
5. `<main>` holds two pictures and at most 2,400px at 1440×900, and `/ko` shows no English picture. Same e2e file.

## Risks

1. **The headline reads as a fake.** The frame repeats its numbers and the caption calls it an example. Probe: criterion 1 also asks.
2. **English hides two of the three ringed names** at the mock's scale. The capture's concept set is tuned until criterion 2 passes.
3. **"3 features" hides eight files no feature records.** They stay in the count, dimmer; the app groups them as *Outside the map*.

## Revisions

- 2026-12-14: first draft, two directions for mock-ups.
- 2026-12-14: the owner picked the files-and-features frame, smaller. New H1 from the example's numbers, final English.
- 2026-12-14: built. The H1 numbers are typed and tested instead of formatted; the motion is one fade of the marked map, since a
  path-by-path reveal kept the reader waiting; every path stays on a phone.
- 2026-12-15: real pictures. Each feature owns two of the fourteen files, so a dim file never looks missed; phones cut both pictures
  to the part the text names; the concept picture is 672×378, the height of the app's whole panel.
