---
title: Readability on a dense working screen, beyond type size
doc_type: research
status: current
area: design-system
date: 2026-12-21
---

# Readability on a dense working screen, beyond type size

Date: 2026-12-21. Question: on a screen a developer watches while agents
work, such as Running, what makes text faster to read, other than making it
larger? Sources are design systems and content guides from public-service
and product teams. Every claim below is our own wording; nothing is quoted.
Source S13 is the same web interface guidelines entry that
`2026-12-21-designing-screens-of-agents-at-work.md` lists.

## What the sources agree on

1. **The first words carry the line.** Readers skim, so the most important
   words go first and the detail follows. An action line opens with its
   verb or its objective, not with a lead-in such as "you can" (S1, S11).
2. **Say a thing once.** A title that repeats itself wastes characters that
   could carry more information, and the first paragraph should not restate
   the summary above it. If two lines carry the same word, one of them is
   doing the other's job (S1, S2).
3. **Cut by meaning, not by count.** Shorten by dropping the part that
   changes no decision. A unit of detail the reader cannot act on, such as
   seconds after the first minute, is noise. Plain everyday words serve
   experts as well as newcomers (S3, S10).
4. **Say what the reader can do.** Instructions state the possible action
   rather than the barrier (S11). Negative contractions in particular are
   often misread as their opposite (S3).
5. **Keep terms and phrasing consistent.** An object or action keeps one
   name across the product, and sibling titles share one grammatical form:
   all nouns or all verb phrases (S10, S11).
6. **On a task screen, keep sizes small and few.** There are two type sets.
   Productive type is compact, for people doing a job inside one screen for
   a long time. Expressive type is larger, for reading and browsing. The
   larger sizes suit content that is not held in a container, card or data
   table. Inside one task, component or region the type styles stay
   consistent: people take type size as a signal of importance without
   thinking about it, and mixing styles in one place muddles that signal
   (S6). A lead paragraph size is used at most once per page, and the
   smaller body size only now and then (S4, paragraphs page).
7. **Rank comes from weight, order and contrast before size.** Change the
   weight to set emphasis and hierarchy, and do not lean on colour as the
   main means (S8). A heading larger than the page title is a rare
   exception, kept for critical data (S9).
8. **Measure and leading.** Lines stay under about 75 to 100 characters
   (S5, S8, S9). Line heights sit on the spacing grid, so the gaps between
   blocks fall on the same rhythm as the lines (S4, S9).
9. **Numbers.** Numbers that change on screen, or that are compared down a
   column, use equal-width figures so they hold still and line up (S9,
   S13). A number and its unit are kept together with a fixed space (S13).
   Titles, headings and interface labels use numerals rather than spelled
   numbers, and labels may use the percent symbol (S12).
10. **Tables.** Row sizing is consistent through a table, and the header
    row matches the body rows (S7).
11. **Status is never colour alone.** A coloured state also has words
    (S13).

## When a larger size helps, and when it hurts

A larger size helps when it marks the one entry point of a view that has
open space around it, or a lead read once.

It hurts in five cases. The first is sourced; the other four are our own
observations from the Running pictures, not claims from the sources.
- It sits inside a container, card or data table, where the neighbouring
  text shares one style set (S6).
- It pushes the next rows below the fold.
- It takes all the light, so a second urgent state cannot compete.
- It holds words that repeat a smaller label.
- It replaces order and weight, which would have done the same job at a
  smaller size.

How many sizes does a screen need? The sources' product sets, read
together, suggest three or four on a working screen: body, a small size
for supporting text, one step up for the item that leads, and at most one
display size outside containers (S4, S6, S9). This count is our reading
across the sets, not a figure any one source states.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Create a clear structure for your content](https://guidance.publishing.service.gov.uk/writing-to-gov-uk-standards/writing-guidelines/clear-structure/) | Government Digital Service, undated | 2026-12-21, full | Open Government Licence v3.0, Crown copyright | Most important words first; headings not phrased as questions; first paragraph does not restate the summary | ours | asserted |
| S2 | [Write clear titles](https://guidance.publishing.service.gov.uk/writing-to-gov-uk-standards/writing-guidelines/clear-titles/) | Government Digital Service, undated | 2026-12-21, full | Open Government Licence v3.0 | Titles free of repetition; a title understood on its own; the verb form matches the page's purpose | ours | asserted |
| S3 | [Use clear language](https://guidance.publishing.service.gov.uk/writing-to-gov-uk-standards/writing-guidelines/clear-language/) | Government Digital Service, undated | 2026-12-21, full | Open Government Licence v3.0 | Plain words suit experts too; negative contractions are misread | ours | asserted |
| S4 | [Type scale](https://github.com/alphagov/govuk-design-system/blob/main/src/styles/type-scale/index.md) and [Paragraphs](https://github.com/alphagov/govuk-design-system/blob/main/src/styles/paragraphs/index.md) | GOV.UK Design System team, undated | 2026-12-21, full, api | MIT (repository) | Line heights on the spacing grid (type scale); a lead paragraph at most once per page, the smaller body size only now and then (paragraphs) | ours | asserted |
| S5 | [Layout](https://github.com/alphagov/govuk-design-system/blob/main/src/styles/layout/index.md) | GOV.UK Design System team, undated | 2026-12-21, part, api | MIT (repository) | About 75 characters per line through a two-thirds column | ours | asserted |
| S6 | [Typography, style strategies](https://github.com/carbon-design-system/carbon-website/blob/main/src/pages/elements/typography/style-strategies.mdx) | IBM Carbon team, undated | 2026-12-21, full, api | Apache-2.0 (repository) | Productive against expressive type; larger sizes for content outside a container, card or data table; consistent styles within a task, component or region | ours | asserted |
| S7 | [Data table usage](https://github.com/carbon-design-system/carbon-website/blob/main/src/pages/components/data-table/usage.mdx) | IBM Carbon team, undated | 2026-12-21, part, api | Apache-2.0 (repository) | Consistent row sizing; header row matches the body rows | ours | asserted |
| S8 | [Typography](https://github.com/primer/design/blob/main/content/foundations/typography.mdx) | GitHub Primer team, undated | 2026-12-21, full, api | MIT (repository) | Hierarchy set by changing weight, not mainly by colour; about 80 characters; letter spacing left alone | ours | asserted |
| S9 | [Typography](https://github.com/patternfly/patternfly-org/blob/main/packages/documentation-site/patternfly-docs/content/foundations-and-styles/styles/typography/typography.md) | Red Hat PatternFly team, undated | 2026-12-21, full, api | MIT (repository) | Equal-width figures for changing numbers; 20 to 100 characters; line height sets spacing; size exceptions only for critical data | ours | asserted |
| S10 | [Best content design practices](https://github.com/patternfly/patternfly-org/blob/main/packages/documentation-site/patternfly-docs/content/content-design/best-practices.md) | Red Hat PatternFly team, undated | 2026-12-21, full, api | MIT (repository) | Fewer words; consistent terminology across a product; content split into small related sections | ours | asserted |
| S11 | [Technical and interface writing](https://github.com/18F/content-guide/blob/18f-pages/_pages/our-style/technical-and-interface-writing.md) | 18F, US General Services Administration, undated | 2026-12-21, full, api | CC0 (repository README); repository archived | Open with the verb or the objective; state the possible action; sibling titles in one form | ours | asserted |
| S12 | [Numbers, percentages, and dates](https://github.com/18F/content-guide/blob/18f-pages/_pages/our-style/numbers-and-percentages.md) | 18F, undated | 2026-12-21, full, api | CC0 (repository README) | Numerals in titles, headings and interface labels; the percent symbol in labels | ours | asserted |
| S13 | [Web interface guidelines](https://github.com/vercel-labs/web-interface-guidelines) | Vercel, a vendor, undated | 2026-12-21, full, api | MIT; ideas only | Equal-width figures; a fixed space between a number and its unit; status not colour alone | ours | asserted |

Not read in this round: Material's GitHub documentation (time), and the
18F published site, whose address now redirects; the archived repository
was read instead. Every source states guidance. None reports a measurement
of its own that we read, so each is marked asserted. S1 and S3 cite
reading and preference studies that we did not read.
