---
title: Narrowing search results without a query language
doc_type: research
status: current
area: product
date: 2026-12-21
---

# Narrowing search results without a query language

**Question.** How do well-regarded products and design systems let a person
narrow search results quickly without learning a query language? What do
they recommend about filter chips beside results, typed filter tokens that the
interface writes, saved views, counts per filter, one filter vocabulary across
several search places, and restoring a search when the person comes back?

**Answer.** Six patterns have the best support. They are ranked by how much
evidence stands behind them and how well they fit a command palette over a
concept map:

1. Show each applied filter as a removable chip beside the results, with one
   action that clears them all.
2. Use one field in which a typed filter and a clicked choice become the same
   token.
3. Show how many results each choice would leave, and give a next step when
   nothing is left.
4. Let people keep named views.
5. Use one filter grammar in every place that searches.
6. Bring the last query back after an interruption.

The only measured results are a small 2003 study of faceted search, reported
in a 2009 book; an A/B test of GOV.UK autocomplete; and a log study of people
who use operators. Everything else is design-system guidance, a stated
preference or an observation. The sources disagree on three points: whether to
show result counts prominently, where the filters go, and whether filters
should persist.

Nothing here is legal advice. All text is in our own words, and nothing is
quoted. NN/g articles are read for ideas only, under its copyright page (S24).

## The six patterns

### 1. Applied filters as removable chips, with one "clear all"

*What it is.* Each active filter appears as a small label near the results.
Values from one field share a label, and each label or group can be removed.
A "Clear filters" action follows the last label (S1, S10). Filters of
different fields combine with AND, and values within one field combine with OR
(S1, S8, S12). Adding a filter should never increase the results (S12).
Labels name the value well enough to stand alone, for example "High risk"
rather than "High" (S4). Names of fields and values should be predictable,
free of jargon and ordered by what matters to the people using them (S6; not
checked).
When filters are hidden in a menu or drawer, the closed control shows how many
filters are applied and can clear them without being reopened (S19).

*When it works.* It works when the set holds a few fields with small,
discrete values, such as kind, status or domain, and the person does not yet
know what the set contains (S1). A faceted interface showed each facet's
current path, and each step could be removed or widened to its parent (S16;
not checked).

*When it fails.* It fails when the facets do not match how people think, when
there are too many or they nest too deeply, or when labelling the items costs
too much (S16). In one live government service, some people did not notice
they could filter and tried the column headings instead (S10). The
documentation of one design system still lists, as an open question, whether
the applied filters should always be visible (S10).

*Measured.* In a study reported by Hearst, 32 students compared a faceted
interface with a keyword baseline on a collection of about 35,000 items. The
faceted interface was rated significantly easier to use and to browse, and
91% preferred it overall. About half preferred the baseline for a simple task
that needed one facet. The faceted interface was much slower, and the
participants disliked that (S16). This is one small study, read second-hand
from the book.

### 2. One field: type a token or click it, and get the same token

*What it is.* A query is made of tokens with three parts: a field, an
operator such as "is" or "is not", and a value. A person can build a token by
picking the field, then the operator, then the value from lists that open on
focus, or by typing it. Typed text becomes a token only when it matches a
valid value, and otherwise stays free text (S3). GitHub Projects suggests
values as a field name is typed. On a board, clicking a value shown on an item
filters the view to that value, and clicking it again removes the filter (S8).
GitHub's command palette narrows the kind of result with a
single prefix character, and `?` shows help inside the palette (S17). An
earlier product turned typed keywords into facet selections, for example a
typed name into an "Artists" choice (S16).

*When it works.* GitLab keeps the full token filter for its richest lists,
issues and merge requests. Simpler lists get a search field and three to five
dropdowns (S2). Each token part can be clicked and edited, and one action
removes everything (S3).

*When it fails.* Typed values that match nothing lead to empty results;
suggesting only valid values avoids that (S1, S3). Few people use operators.
A log study found that people who use operators search very differently from
others, but its abstract gives no shares (S21). The claim that fewer than one
person in five uses Boolean operators comes from a search result only and is
unconfirmed.

### 3. Counts per choice, and no dead end at zero

*What it is.* Hearst describes counts beside facet values as query previews,
and lists avoiding empty results as a design goal of faceted navigation
(S16). NN/g says the counts help people avoid zero results (S5). Carbon always
shows the number of results, zero included, and a count for each scope (S20).
When nothing is found, say so briefly and offer a next step, such as adjusting
or clearing the filters (S20, S22; S22 not checked). Each filter should be
easy to undo when it brings the results to zero (S12).

*When it works.* It works when results update within about a second (S5).

*When it fails.* With batch filtering (choose several, then press Apply), live
counts are harder to provide (S5). GOV.UK made its result count less
prominent, because the volume of its content could overwhelm people (S11).

### 4. Saved views as named tabs

*What it is.* A view holds the filters, the search text, the sort and the
grouping, and appears as a tab. A changed view shows an unsaved-change mark,
which the person may ignore (S7; not checked). Polaris offers "Save" or "Save
as", and views can be renamed, duplicated and deleted. It separates looking at
a view from editing its filters, and promotes no more than two or three
filters (S4).

*When it fails.* No source measured how often people reuse saved views. A
search found only anecdotes either way (unconfirmed). Old saved links must
keep working when the query grammar changes. GitHub kept its old flat syntax
for that reason, and compared the old and new search on 1% of traffic before
release (S18).

### 5. One filter vocabulary across every search place

*What it is.* The same grammar works in the command palette and in the main
search (S17). Project filters also drive the charts (S8), and the new issue
syntax spread from one tab to the dashboard and the API (S18). One government
department documented 14 services that use a filter and found that their
styling and behaviour differed. Its working group recommended the existing
MOJ filter component for most teams, with presentation varying by service
(S13).

*When it fails.* No source measured the cost of having several vocabularies.
The DfE evidence is a review of services and feedback from teams (S13).

### 6. Bring the search back after an interruption

*What it is.* Someone who searches, leaves for another app and comes back
expects the search words and results still there. It is enough to keep the
query, not the results (S15). Windows treats an app the system closed and an
app the person closed the same way: both restore (S14).

*When it fails, and the disagreement.* Android expects a clean start after a
deliberate close, but names a browser that reopens on the last page as an
exception (S15). The MOJ pattern keeps no filters across sessions or
navigation by default, and keeps a named filter only where a clear need
exists (S9). In Carbon, a filter chosen in focused search stays until the
person removes it or starts a new session (S20). On focus with an empty field,
Carbon shows recent searches (S20).

## Placement and timing, where the sources disagree

- **Left column, top row, or above the results.** Carbon puts multiple filter
  categories on the left or in a row above the data, never inside a menu
  (S19). DWP found that
  everyone asked preferred the left column. This was a preference, not a
  measure of performance (S12). GOV.UK moved its filters into one panel above
  the results, after analytics showed that few people used them (S11).
- **Apply button or instant update.** Carbon and NN/g use instant updates for
  one category, or for people who are exploring, and batch for several
  categories or slow data (S19, S5). DWP believes batch filtering is better
  and lists that as a theory still to test (S12). At DfE, several teams found
  that an Apply button at the bottom of long lists helped (S13).
- **Counts.** Carbon always shows counts (S20). GOV.UK made its count less
  prominent (S11).
- **Persistence.** See pattern 6 (S9, S14, S15, S20).

GOV.UK autocomplete is the only A/B result. Autocomplete was shown in 55% of
the searches where it could appear, with a 92% click-through rate when a
suggestion was used. In a comment, the author gave 65% for the group without
autocomplete (S11).

## What stays unproven

- No source tested any of these patterns in a command palette over a graph.
- The Baymard Institute's measured studies of e-commerce filtering were not
  read, because its terms bar automated reading (S23). A person could read
  them and add notes.
- No study measures whether chips or a typed field serves beginners better.
  A test would settle it: give six non-developers and six developers the same
  five narrowing tasks in a palette with chips only, and in one with chips
  that also write tokens. Measure time and errors.
- No study measures reuse of saved views, or the effect of restoring a
  search on return.
- Carbon's filtering page cites PatternFly among its references, so S19 and
  S1 may share one origin on chips and clearing.
- A citation check on 2026-12-21 did not open S6, S7 or S22, and did not
  check the S16 claim that each facet's current path was shown. Those claims
  are marked "not checked" where they stand.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Filters](https://github.com/patternfly/patternfly-org/blob/main/packages/documentation-site/patternfly-docs/content/patterns/filters/filters.md) | Red Hat PatternFly, 2025-11-18 | 2026-12-21, full, api | MIT (repository) | Removable labels; AND across fields, OR within; faceted filter fits unknown sets; typeahead over valid values | ours | rule |
| S2 | [Filtering](https://design.gitlab.com/patterns/filtering) | GitLab Pajamas, 2026-11-02 | 2026-12-21, part | MIT (source repository, Copyright GitLab Inc.) | Search vs filter; complexity scale; three to five dropdowns | ours | rule |
| S3 | [Filter](https://design.gitlab.com/components/filter) | GitLab Pajamas, 2026-11-02 | 2026-12-21, part | MIT (source repository, Copyright GitLab Inc.) | Field, operator and value tokens, built by picking or typing; valid-only tokens | ours | rule |
| S4 | [Index filters (archived repository)](https://github.com/Shopify/polaris/blob/main/polaris.shopify.com/content/components/selection-and-input/index-filters.mdx) | Shopify Polaris, 2024-01-14 | 2026-12-21, full, api | MIT-style licence with an added restriction on use outside Shopify apps; ideas only | Saved views as tabs; Save or Save as; two or three promoted filters; self-explaining labels | ours | rule |
| S5 | [User intent affects filter design](https://www.nngroup.com/articles/applying-filters/) | Katie Sherwin, NN/g, 2016-02-07 | 2026-12-21, part | all rights reserved; ideas only | Batch or interactive; counts avoid zero results; about one second | ours | asserted |
| S6 | [Defining helpful filter categories and values](https://www.nngroup.com/articles/filter-categories-values/) | Kate Moran, NN/g, 2018-07-15 | 2026-12-21, part | all rights reserved; ideas only | Appropriate, predictable, jargon-free, prioritised names | ours | asserted |
| S7 | [Managing your views](https://github.com/github/docs/blob/main/content/issues/planning-and-tracking-with-projects/customizing-views-in-your-project/managing-your-views.md) | GitHub Docs, 2026-03-18 | 2026-12-21, full, api | CC-BY-4.0 | Views as tabs; unsaved-change dot; duplicate, rename, reorder | ours | rule |
| S8 | [Filtering projects](https://github.com/github/docs/blob/main/content/issues/planning-and-tracking-with-projects/customizing-views-in-your-project/filtering-projects.md) | GitHub Docs, 2026-12-17 | 2026-12-21, part, api | CC-BY-4.0 | Suggestions while typing; click a value on a board to filter to it; one grammar for views and charts | ours | rule |
| S9 | [Filter a list (to be reviewed since June 2021)](https://github.com/ministryofjustice/moj-frontend/blob/main/docs/patterns/filter-a-list/index.md) | MOJ Design System, 2026-10-26 | 2026-12-21, full, api | MIT (repository) | No persistence by default; filters instead of advanced search | ours | rule |
| S10 | [Filter (to be reviewed since June 2021)](https://github.com/ministryofjustice/moj-frontend/blob/main/docs/components/filter/index.md) | MOJ Design System, undated | 2026-12-21, part, api | MIT (repository) | Selected filters on top, removable; people in a live service missed filtering (observation, no measures) | ours | asserted |
| S11 | [Making it quicker and easier to search on GOV.UK](https://insidegovuk.blog.gov.uk/2024/12/12/making-it-quicker-and-easier-to-search-on-gov-uk) | Catriona Fraser and Monica Crusellas, GOV.UK, 2024-12-12 | 2026-12-21, part | Open Government Licence v3.0 | Filters above results; quieter count; autocomplete A/B figures | ours | measured |
| S12 | [Filters research](https://design-system.dwp.gov.uk/research/filters) | DWP Design System, 2026-01-30 | 2026-12-21, part | no licence seen for the text; ideas only | Left column preferred in one service test (preference, no measures); batch believed better, a theory to test; easy undo at zero | ours | asserted |
| S13 | [Applying filters consistently in DfE](https://dfedigital.blog.gov.uk/2025/03/03/applying-filters-consistently-in-dfe) | Casey Hindle, Steve Milnes, Joe Gibb and David Homer, DfE, 2025-03-03 | 2026-12-21, part | Open Government Licence v3.0 | 14 services using filters differed in styling and behaviour; existing MOJ component for most teams; Apply at the bottom of long lists helped | ours | asserted |
| S14 | [App lifecycle](https://github.com/MicrosoftDocs/windows-dev-docs/blob/docs/uwp/launch-resume/app-lifecycle.md) | Microsoft, 2024-10-01 | 2026-12-21, part, api | CC-BY-4.0 | Restore after the system or the person closes the app | ours | rule |
| S15 | [Save UI states](https://developer.android.com/topic/libraries/architecture/saving-states) | Android Developers, undated | 2026-12-21, full | Apache-2.0 (site documentation licence) | Search kept after an interruption; clean start after a full dismissal; keep the query only | ours | rule |
| S16 | [Integrating navigation with search](https://searchuserinterfaces.com/book/sui_ch8_navigation_and_search.html) | Marti A. Hearst, Cambridge University Press, 2009 | 2026-12-21, part | copyright, free to read online by permission; ideas only | Counts as query previews; avoiding empty results as a goal; Flamenco study figures; keywords mapped to facets | ours | measured |
| S17 | [GitHub Command Palette](https://github.com/github/docs/blob/main/content/get-started/accessibility/github-command-palette.md) | GitHub Docs, 2026-12-17 | 2026-12-21, part, api | CC-BY-4.0 | Scope shown; one-character prefixes; full search syntax in the palette | ours | rule |
| S18 | [Issues search nested queries: how we rebuilt it](https://github.blog/developer-skills/application-development/github-issues-search-now-supports-nested-queries-and-boolean-operators-heres-how-we-rebuilt-it/) | Deborah Digges, GitHub, 2025-05-13 | 2026-12-21, part | GitHub terms, no licence for the text; ideas only | Old saved queries kept working; 1% comparison; same grammar spread to more places | ours | measured |
| S19 | [Filtering](https://github.com/carbon-design-system/carbon-website/blob/main/src/pages/patterns/filtering/index.mdx) | IBM Carbon, 2024-02-26 | 2026-12-21, full, api | Apache-2.0 (repository) | Batch or instant; multiple categories left or top, never in a menu; count on a hidden filter; clear per field and for all | ours | rule |
| S20 | [Search](https://github.com/carbon-design-system/carbon-website/blob/main/src/pages/patterns/search-pattern/index.mdx) | IBM Carbon, 2022-03-31 | 2026-12-21, part, api | Apache-2.0 (repository) | Always show counts; no dead ends; recent searches on focus; filter kept for the session | ours | rule |
| S21 | [Investigating the querying and browsing behavior of advanced search engine users (SIGIR 2007)](https://www.microsoft.com/en-us/research/?p=145420) | Ryen W. White and Dan Morris, undated | 2026-12-21, part | Microsoft site terms; ideas only | People who use operators behave differently (abstract only) | ours | measured |
| S22 | [Empty state](https://github.com/patternfly/patternfly-org/blob/main/packages/documentation-site/patternfly-docs/content/components/empty-state/empty-state.md) | Red Hat PatternFly, 2025-11-18 | 2026-12-21, part, api | MIT (repository) | No results: say so briefly, offer a next step | ours | rule |
| S23 | [Terms and conditions](https://baymard.com/terms-and-conditions) | Baymard Institute, 2026-03-18 | 2026-12-21, refused | terms bar automated extraction (seen in a search result) | nothing | none | none |
| S24 | [Copyright and reprint information](https://www.nngroup.com/copyright-and-reprint-info/) | Nielsen Norman Group, undated | 2026-12-21, terms page | all rights reserved; a few words may be quoted; linking allowed | Terms for S5 and S6 | none | rule |
