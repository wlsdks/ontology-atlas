---
title: Working methods from service and product design, for screens of agents at work
doc_type: research
status: current
area: process
date: 2026-12-21
---

# Working methods from service and product design, for screens of agents at work

**Question.** Which working methods do service and product design teams
publish in their service manuals, design systems and assessment guides, free
to read and to write about, and which would most improve the Running screen,
where a developer watches agents at work, their time and the load on the
computer?

**Answer.** Nine methods carry over, and each can be checked on a mockup:
write down the reader's questions first, do a first pass too coarse for
detail, test with the worst data a real user would produce, keep everything
still while a neighbour changes, build a few type styles on one spacing unit,
give every movement a role, draw quantities as word-sized charts beside their
numbers, show depth through one system of named levels, and write review
findings that name a rule, a place and a fix. The evidence comes from the
GOV.UK Service Manual and Design System, GDS design notes and service
assessments, 18F, IBM's Carbon, GitHub's Primer, Red Hat's PatternFly, the
Equinor Design System and Google's Material Components. Two MIT-licensed skill
files remain as secondary sources.

The numbers in the instructions are ours, not findings of any source: four
questions, two text sizes, three findings, and never cutting a number. Each
method marks what is ours. Only our own words go into Atlas, and the brief
names no maker and asks for no one's style.

This file adds to the earlier ADE design principles research (time on one
steady scale, moving once to explain, drawing several versions) and does not
repeat it. Nothing here is legal advice.

## How each source may be used

| Class | Meaning | Sources |
|---|---|---|
| (a) open licence | May be adapted, keeping the notice the licence asks for | S1, S4-S6, S8, S11, S15, S16, S30-S32 (Open Government Licence v3.0; GOV.UK Design System code MIT); S7, S33 (US public domain, CC0 1.0); S3, S9, S17, S18, S21-S24, S28, S29 (Apache-2.0 source); S12-S14, S19, S20, S26, S27 (MIT source) |
| (b) free to read | Learn the idea and write our own words; copy no text, figure or image | S2 (copyright notice, no licence seen), S10 (no licence seen on the page), S25 (no licence seen) |

An open licence would allow copying with attribution. We still take ideas
only, in our own words.

## Nine methods, ranked by what they would change on the Running screen

Each method gives the technique in our words, what it changes on a list of
agents with commands, times and states, one instruction the design agent can
be tested on, and what in it is our own.

### 1. Write down the reader's questions before drawing

Service teams start from what people are trying to get done. The GOV.UK Service
Manual records each need in the user's own terms, as what they want to do and
why, focuses on the needs that matter most, and treats any idea that did not
come from users as an assumption still to test (S1). Government guidance on
dashboards builds one only for a need someone has named, and first asks its
users which trends they follow, what they will do with the figures and which
decisions rest on them (S2). Carbon orders a dashboard's content by importance
and keeps the number of metrics small (S3).

- *On Running:* the questions are which agent needs me, what each is doing
  now, how long it has run, and what it costs the computer. Opening a row is
  no longer needed for those four answers.
- *Instruction:* the mockup is preceded by at most four reader questions. A
  person who has not seen the screen answers every one from the 1440 px picture
  without clicking. A question that cannot be answered is a failed draft.
- *Ours:* the limit of four questions and the test of answering without a
  click. No source sets either.

### 2. Do a first pass too coarse for detail

GDS designers advise the least work that teaches the most: quick sketches
while a project is still vague, quick and rough prototypes to find the big
problems, and no colour at first, because it draws comments on styling (S6).
Ideas are quicker to work out on paper than in code, and a sketch keeps
options open (S5). The Service Manual uses sketches to explore ideas with
colleagues, and coded prototypes for research with users, which also help the
whole team (S4). In 18F's design studio each person
sketches alone for 15 to 20 minutes, with drawing skill beside the point,
before the group combines the strongest parts (S7).

- *On Running:* a screen that came out too full usually gained its parts
  before its structure was settled. A coarse pass forces the choice of the few
  regions (needs you, working, finished, the computer) before badges, chips and
  icons are drawn.
- *Instruction:* the design agent hands in a coarse picture first: blocks and
  labels only. It lists every element it adds afterwards and the question from
  method 1 that each one answers. An element without a question is removed.
- *Ours:* nothing smaller than a text line in the coarse pass. No study was
  found that compares coarse-first with detail-first.

### 3. Test with the worst data a real user would produce

Sample data picked to look tidy hides the cases that break a layout. GOV.UK
sizes its name fields from population data or data about existing users,
supports every character users may need to enter, numbers and symbols
included, and expects optional parts to be absent (S8). The Service Manual
asks for research with every kind of user, including those who have
difficulty (S1), and GDS designers bring in real data once a
prototype tests finer detail (S6). Where text must be shortened, Carbon offers
a cut at the start, in the middle or at the end, the middle one for strings
that differ at their start or end, or whose end must stay. It never shortens
titles, labels, error messages or notifications, and always keeps the full
text within reach (S9). Primer
prefers wrapping, warns that a shortened string can come to say something
untrue, notes that the browser decides where a style-sheet cut falls, and
tests with zoom or larger text (S10). GOV.UK notes that long unbroken strings
can push out of narrow spaces such as tables (S11). Two skill files also test
long names and labels (S12, S13).

- *On Running:* branch names that differ only at their end, a command of
  several hundred characters, an agent with no port, elapsed times of zero
  seconds and of 26 hours, one agent, and forty agents.
- *Instruction:* every Running mockup comes with a worst-case version made
  from those values. Two branches that differ only at the end stay
  distinguishable, no figure is cut, and no row grows taller than the others.
- *Ours:* never cutting a number, and the list of edge values for Running.

### 4. Nothing jumps when a neighbour changes

A live list stays readable only if a value can change without pushing anything
beside it. GOV.UK gives figures that update live, such as a counter, digits of
equal width, so they do not drift as the value changes (S11). Primer puts a
loading indicator where its content will appear, so nothing shifts when the
content takes its place, and shows no indicator for waits under about a second
(S14). Equal widths do not cover a value that gains a field, as an elapsed time
does when it passes one hour; the cell is then sized for the longest form the
value can take, an idea we found in a skill file rather than a service source
(S13).

- *On Running:* elapsed times tick and states change every second. If any
  neighbour shifts, the whole list shimmers and looks busier than it is.
- *Instruction:* in a one-minute recording of a live list, no element's box
  moves when another value changes. This holds across the changes from 9:59 to
  10:00 and from 59:59 to 1:00:00, and when a state word is replaced by a
  longer one.
- *Ours:* the recording test and its edge cases.

### 5. Few type styles on one spacing unit, no box inside a box of its kind

GOV.UK keeps one type scale whose line heights are multiples of 5 px (S15), and
every value of its spacing scale is a multiple of 5 px too, though the steps
widen as the values grow (S16). Its guidance asks a new style to sit on a point
of the type scale, and holds two points back for exceptions (S15). Carbon's
spacing tokens are multiples of 2, 4 and 8 px, tied to its grid and type scale
(S17). Its productive type set is the condensed one, meant for product screens
where people stay on one page to finish a task (S18). Primer offers a set of
named styles, each fixing size, family, weight and line height, on a 4 px grid
(S19). Equinor's design system lists a card inside another card as a don't
(S20). Carbon allows nesting up to three levels, and a component placed on a
layer takes the next layer's tokens (S22).

- *On Running:* fewer sizes and fewer boxes give a calmer first look. The
  structure comes from gaps of two known sizes, not from cards inside cards.
- *Instruction:* the scale sheet holds at most two text sizes and one code
  size. Every gap is a multiple of one base unit, with one gap size inside a
  row and one between groups. No surface sits inside another surface of the
  same kind.
- *Ours:* two text sizes and one code size. No source sets a number.

### 6. Give every movement a role; motion follows how often a thing changes

Carbon separates quick, quiet motion for everyday task moments from vivid
motion kept rare for moments that matter, such as alerts. Its approach names
the key moments first and then gives each one a kind of motion, and its
checklist asks which problem a movement solves and removes or tones down any
that people notice often (S23). Things that mean the same move the same way
(S24). Primer keeps loading animation quiet and avoids many at once (S14).

From a skill file (S12), in our structure: for each event, list what moves and
pick the one movement the eye should follow; every other one supports it or
goes. When two movements compete for first place, the screen's order of
importance is unclear, and that is fixed in the layout, not in the timing. A
group that appears arrives as one piece, not item by item. Then go through the
animations already in the product and drop any that a key press starts, that
a person sees many times a day, or that moves figures someone is reading while
their value stays the same (S12, S23). A stable key per data item lets a row
that stays move to its new place instead of being drawn again as another
(S25).

Carbon suggests staggering the rows of a table by about 20 ms each, with the
whole within 500 ms (S24). We choose no stagger on a live list: rows still
moving while a person reads them hide which value changed. This is our stated
choice, not a finding of any source.

- *On Running:* only a change of state moves a row, keyed by the agent. Ticking
  times, new output lines and hover do not move anything.
- *Instruction:* each state change in the build sheet has a motion table with
  exactly one lead and a list of what does not move and why. A movement that
  no event in the table explains is deleted. A live list has no stagger.
- *Ours:* the motion table, and no stagger on a live list.

### 7. Word-sized charts beside their numbers

PatternFly sets sparklines in tables, reports and dashboards, often for use of a
resource over time, without axes and with the item's name under the chart or to
its left (S26). Its bullet chart compares one value with targets and thresholds,
shows values under or over the whole, and fits much into a small space
(S27).

- *On Running:* processor and memory per agent become a small bar with a mark
  for its usual level, not a gauge or a card of numbers.
- *Instruction:* every resource figure fits within the height of one text line
  and stands beside its number. Rows share one scale. Ranges use at most three
  shades of one hue, with no frame and no legend. The screen still separates
  every state when rendered in grey.
- *Ours:* one scale shared across rows, the limit of three shades, and the
  greyscale test. No source in this field sets them.

### 8. One system of named depth levels on dark surfaces

Carbon builds depth from layers of one grey ramp. In dark themes each added
layer is one step lighter, while light themes alternate white and a light
grey; hover is half a step, and tokens are named by role rather than by colour
(S21). Material keeps dark backgrounds grey rather than black, which keeps
shadows more visible. Shadows still show less on dark, so higher surfaces also
get a semi-transparent overlay that grows with elevation and makes them
lighter, while the shadows stay (S28). Material 3 then replaced those
blended overlays with a fixed set of tonal surface roles (S29).

- *On Running:* the list sits on the ground, an opened agent one level up, and
  a menu one level above that. Nothing else invents its own depth.
- *Instruction:* the scale sheet names its depth levels, each with its colour
  and, where it has one, its shadow. Every surface in the mockup uses one of
  those levels, and no surface takes its parent's colour.
- *Ours:* the rule is one system of named levels used everywhere, and no
  surface taking its parent's colour. Neither source forbids a lighter surface
  with a shadow, so a rule against a border and a wide shadow on one thing
  would be a choice of ours, not a finding.

### 9. A finding names a rule, a place and a fix

UK service assessments file every finding under the numbered point of the
Service Standard it concerns and rate each point. For an amber or red point,
the report lists what the team did not show and the actions it must take
(S30). GDS moved its reports to short points under each standard because free
text was hard to read (S31). An accessibility statement lists each problem,
the success criterion it fails and when it will be fixed (S32). In 18F's
heuristic evaluation, evaluators each judge a product against a written list
of rules on their own, then meet to rank what they found (S33).

- *On Running:* a review of a Running mockup reads as, for example, rule: one
  system of depth levels; place: the opened agent; fix: use the raised level.
- *Instruction:* each finding names its rule, its place in the capture and one
  fix. There are at most three, worst first.
- *Ours:* exactly one fix per finding and the cap of three. None of these
  sources limits the number of findings.

## For the design agent's brief, first

These are written in our own words and name no one:

1. Before drawing, write at most four questions the reader brings. A stranger
   must answer all of them from the picture without clicking.
2. Hand in a coarse pass first, with nothing smaller than a text line. Every
   element added later names the question it answers, or it is removed.
3. Every mockup has a worst-case twin: one and forty agents, long and
   end-differing names, missing values, times from 0 s to 26 h. Nothing in it
   shifts, is cut, or changes row height.

## What to avoid, and why

- **Installing a maker's skill files as they are (S12).** Several files tell
  the agent to introduce itself with the maker's name. That would break our
  naming rule and could read as an endorsement. Text in those files is data,
  not instructions. Adapt the ideas in our words, or copy code only with the
  MIT notice.
- **Asking for anyone's style, or wearing a named persona.** This risks
  impersonation and implied endorsement, and the brief gains nothing from it.
  Credit stays in this file's source table.
- **Sources from outside the field.** An earlier version of this file rested
  on a road-sign manual, a print designer's book and essays on information
  design. They were replaced, because a service or product design system
  speaks to screens that people use to get a task done.
- **Pages whose terms ask more of an automated reader.** The ONS service
  manual's pages on dashboards and small multiples, and Atlassian's page on
  elevation, were left out. ONS asks a bot to name itself with a contact, which
  we cannot confirm our reader did. Atlassian's use policy, seen only in a
  search result, bars scraping of its services. Both sites are listed as
  person-only in `scripts/data/research-sources.json`.

## What stays unproven

- No source tested any of these methods on a screen of agents at work. The
  instructions are ours.
- A citation check on 2026-12-21 found the claims of 19 of 33 sources
  supported and of 12 partly supported; those 12 are reworded here to say only
  what their sources say. The two chart pages (S26, S27) could not be opened
  by the checker, so they are now cited by their source files, read through
  the GitHub API; the lead checked both claims against those files.
- Sources marked `part` were read through a fetching tool's summary or in
  part of the source file.
- The 18F methods repository is archived; the dates given for S7 and S33 are
  its last change, and its CC0 dedication still applies.
- What would settle the ranking: draw the Running list for one recorded
  session twice, once with methods 1, 2 and 5 and once without. Show each to
  six developers for five seconds, and count how many of the four questions
  they answer.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Learning about users and their needs](https://www.gov.uk/service-manual/user-centred-design/user-needs) | GDS, GOV.UK Service Manual, 2017-03-23 | 2026-12-21, part | Open Government Licence v3.0 (footer) | Needs in users' words; focus on what matters most; research all kinds of users | ours | rule |
| S2 | [Building and managing dashboards](https://analysisfunction.civilservice.gov.uk/policy-store/data-visualisation-building-and-managing-dashboards) | Government Analysis Function, 2026-02-06 | 2026-12-21, part | copyright notice, no licence seen; ideas only | Ask about users' trends, uses and decisions before building | ours | asserted |
| S3 | [Dashboards](https://carbondesignsystem.com/data-visualization/dashboards/) | IBM Carbon, 2020-10-21 | 2026-12-21, full, api | Apache-2.0 (source repository carbon-design-system/carbon-website); page shows © IBM | Rank by importance; limit metrics | ours | asserted |
| S4 | [Making prototypes](https://www.gov.uk/service-manual/design/making-prototypes) | GDS, GOV.UK Service Manual, 2016-10-18 | 2026-12-21, part | Open Government Licence v3.0 (footer) | Sketches with colleagues; code prototypes for user research | ours | rule |
| S5 | [How designers prototype at GDS](https://designnotes.blog.gov.uk/2014/10/13/how-designers-prototype-at-gds/) | Rebecca Cottrell, GDS, 2014-10-13 | 2026-12-21, part | Open Government Licence v3.0 (footer) | Paper is quicker than code; sketching keeps options open | ours | asserted |
| S6 | [Prototyping tips](https://designnotes.blog.gov.uk/2015/03/19/prototyping-tips/) | Joe Lanman, GDS, 2015-03-19 | 2026-12-21, part | Open Government Licence v3.0 (footer) | Least work for most learning; no colour early; real data for detail | ours | asserted |
| S7 | [Design studio](https://github.com/18F/methods/blob/main/_methods/design-studio.md) | 18F, US GSA, 2024-05-31 | 2026-12-21, full, api | US public domain; CC0 1.0 | Solo sketching before merging | ours | asserted |
| S8 | [Names](https://design-system.service.gov.uk/patterns/names/) | GDS, GOV.UK Design System, 2026-10-08 | 2026-12-21, full, api | Open Government Licence v3.0; code MIT | Size from real population data; support needed characters; missing parts | ours | rule |
| S9 | [Overflow content](https://carbondesignsystem.com/patterns/overflow-content/) | IBM Carbon, 2025-06-11 | 2026-12-21, full, api | Apache-2.0 (source repository carbon-design-system/carbon-website); page shows © IBM | Front, middle and end cuts; never cut labels or errors | ours | rule |
| S10 | [Truncation](https://primer.style/accessibility/patterns/truncation) | GitHub Primer, undated | 2026-12-21, part | no licence seen on the page; ideas only | Prefer wrapping; cuts can mislead; test with zoom | ours | rule |
| S11 | [Font override classes](https://design-system.service.gov.uk/styles/font-override-classes/) | GDS, GOV.UK Design System, 2026-10-08 | 2026-12-21, full, api | Open Government Licence v3.0 (footer); code MIT | Equal-width digits for live figures; long strings break layouts | ours | rule |
| S12 | [Skills for designers and engineers](https://github.com/emilkowalski/skills) | Emil Kowalski, 2026-12-17 | 2026-12-21, part, api | MIT | Motion rules in its skill files; its break-ui skill tests long names and labels | ours | asserted |
| S13 | [Make interfaces feel better](https://github.com/jakubkrehel/make-interfaces-feel-better) | Jakub Krehel, 2026-12-18 | 2026-12-21, part, api | MIT | Reserve the widest form of a value (its typography file); test breaking content | ours | asserted |
| S14 | [Loading](https://github.com/primer/design/blob/main/content/ui-patterns/loading.mdx) | GitHub Primer, 2025-07-02 | 2026-12-21, full, api | MIT (source repository) | No layout shift on load; no indicator under a second; quiet animation | ours | rule |
| S15 | [Type scale](https://design-system.service.gov.uk/styles/type-scale/) | GDS, GOV.UK Design System, 2026-10-08 | 2026-12-21, part, api | Open Government Licence v3.0; code MIT | Line heights in 5 px multiples; new styles asked to sit on the scale | ours | rule |
| S16 | [Spacing](https://design-system.service.gov.uk/styles/spacing/) | GDS, GOV.UK Design System, 2026-10-08 | 2026-12-21, part, api | Open Government Licence v3.0; code MIT | Spacing values all multiples of 5 px, steps widening | ours | rule |
| S17 | [Spacing](https://carbondesignsystem.com/elements/spacing/overview/) | IBM Carbon, 2024-02-22 | 2026-12-21, part, api | Apache-2.0 (source repository carbon-design-system/carbon-website); page shows © IBM | Tokens in multiples of 2, 4 and 8 tied to grid and type | ours | rule |
| S18 | [Typography style strategies](https://carbondesignsystem.com/elements/typography/style-strategies/) | IBM Carbon, 2025-03-12 | 2026-12-21, part, api | Apache-2.0 (source repository carbon-design-system/carbon-website); page shows © IBM | Condensed productive set for task screens | ours | rule |
| S19 | [Typography](https://github.com/primer/design/blob/main/content/foundations/typography.mdx) | GitHub Primer, 2025-07-02 | 2026-12-21, part, api | MIT (source repository) | Named styles fixing size, family, weight, line height on a 4 px grid | ours | rule |
| S20 | [Card](https://github.com/equinor/design-system/blob/main/apps/design-system-docs/versioned_docs/version-1.1.0/components/surfaces/card.md) | Equinor Design System, 2026-01-29 | 2026-12-21, full, api | MIT (repository) | No cards inside cards | ours | rule |
| S21 | [Color overview](https://carbondesignsystem.com/elements/color/overview/) | IBM Carbon, 2025-04-14 | 2026-12-21, part, api | Apache-2.0 (source repository carbon-design-system/carbon-website); page shows © IBM | Layers one step lighter on dark; light themes alternate; hover half step | ours | rule |
| S22 | [Color usage](https://carbondesignsystem.com/elements/color/usage/) | IBM Carbon, 2025-10-06 | 2026-12-21, part, api | Apache-2.0 (source repository carbon-design-system/carbon-website); page shows © IBM | A component on a layer takes the next layer's tokens; up to three levels | ours | rule |
| S23 | [Motion overview](https://carbondesignsystem.com/elements/motion/overview/) | IBM Carbon, 2025-08-27 | 2026-12-21, full, api | Apache-2.0 (source repository carbon-design-system/carbon-website); page shows © IBM | Productive against expressive; key moments; remove often-noticed motion | ours | rule |
| S24 | [Motion choreography](https://carbondesignsystem.com/elements/motion/choreography/) | IBM Carbon, 2024-09-26 | 2026-12-21, full, api | Apache-2.0 (source repository carbon-design-system/carbon-website); page shows © IBM | Same meaning, same motion; suggested 20 ms row stagger within 500 ms | ours | rule |
| S25 | [Object constancy](https://bost.ocks.org/mike/constancy/) | Mike Bostock, 2012-05-16 | 2026-12-21, part | no licence seen; ideas only | A stable key per item, so rows move instead of being redrawn | ours | asserted |
| S26 | [Sparkline chart](https://github.com/patternfly/patternfly-org/blob/main/packages/documentation-site/patternfly-docs/content/components/charts/sparkline-chart/sparkline-chart.md) | Red Hat PatternFly, 2025-11-17 | 2026-12-21, full, api | MIT (repository) | Sparkline in tables, no axes, label under or to the left | ours | rule |
| S27 | [Bullet chart](https://github.com/patternfly/patternfly-org/blob/main/packages/documentation-site/patternfly-docs/content/components/charts/bullet-chart/bullet-chart.md) | Red Hat PatternFly, 2025-11-18 | 2026-12-21, full, api | MIT (source repository) | One value against thresholds, compact | ours | rule |
| S28 | [Dark theme](https://github.com/material-components/material-components-android/blob/master/docs/theming/Dark.md) | Google, Material Components, 2024-05-16 | 2026-12-21, part, api | Apache-2.0 (repository) | Grey not black; overlay lightens higher surfaces while shadows stay | ours | rule |
| S29 | [Color, surface colours](https://github.com/material-components/material-components-android/blob/master/docs/theming/Color.md) | Google, Material Components, 2024-08-27 | 2026-12-21, part, api | Apache-2.0 (repository) | Fixed tonal surface roles replace overlays | ours | rule |
| S30 | [Complete an assessment report](https://deliver-good-services.education.gov.uk/guides/assess-a-service/complete-assessment-report) | Department for Education, 2026-05-21 | 2026-12-21, part | Open Government Licence v3.0 (footer) | Findings per numbered point; what was not shown; required actions | ours | rule |
| S31 | [Service assessments: fixing the basics](https://services.blog.gov.uk/2019/10/24/service-assessments-improvements-fixing-the-basics/) | Leighton Mitchell and Sanjay Poyzer, GDS, 2019-10-24 | 2026-12-21, part | Open Government Licence v3.0 (footer) | Points under each standard read better than free text | ours | asserted |
| S32 | [Sample accessibility statement](https://www.gov.uk/government/publications/sample-accessibility-statement/sample-accessibility-statement-for-a-fictional-public-sector-website) | GDS and CDDO, 2024-09-30 | 2026-12-21, part | Open Government Licence v3.0 (footer) | Problem, failed criterion, date of fix | ours | rule |
| S33 | [Heuristic evaluation](https://github.com/18F/methods/blob/main/_methods/heuristic-evaluation.md) | 18F, US GSA, 2024-05-31 | 2026-12-21, full, api | US public domain; CC0 1.0 | Judge against a written rule list, then prioritise | ours | asserted |
