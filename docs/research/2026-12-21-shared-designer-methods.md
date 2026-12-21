---
title: Working methods that designers have shared freely, for screens of agents at work
doc_type: research
status: current
area: process
date: 2026-12-21
---

# Working methods that designers have shared freely, for screens of agents at work

**Question.** Which working methods have well-known interface, information and
signage designers published themselves, free of licence, copyright or name
problems, and which would most improve the Running screen, where a developer
watches agents at work, their time and the load on the computer?

**Answer.** Seven methods carry over, and all seven can be checked on a
mockup: start from the questions a person brings, do a first pass too coarse
for detail, test with the worst data a real user would produce, keep everything
still while a neighbour changes, build a small scale on one spacing unit, give
every movement a role, and draw quantities as word-sized figures beside their
numbers. Two of the sources are MIT-licensed files we could even adapt, with
their notices. The rest may be read and learned from, but only our own words
may go into Atlas. The brief names no maker and asks for no one's style.

This file adds to the earlier ADE design principles research (time on one
steady scale, moving once to explain, drawing several versions) and does not
repeat it. Nothing here is legal advice. A person decides the two licence
questions marked below.

## How each source may be used

| Class | Meaning | Sources |
|---|---|---|
| (a) open licence | May be adapted, keeping the copyright and licence notice | S2 (MIT), S3 (MIT), S10 (Apache-2.0), S15 (public domain), S16 (code: public domain or MIT) |
| (b) free to read | Learn the idea and write our own words; copy no text, figure or image | S1, S4, S6, S7, S8, S9, S11, S12, S14 |
| (c) avoid | Not used | S13 (refused the reader) |

S9 and S14 are under non-commercial licences, and S9's also forbids
derivatives. Atlas is MIT-licensed and may be passed on commercially, so
neither licence fits our use, and both are treated as (b). S4 carries two terms
that conflict: its publication page offers the Open Government Licence (S5),
while the PDF itself allows reproduction only for non-commercial research and
study. Until a person settles which applies, it is (b).

## Seven methods, ranked by what they would change on the Running screen

Each method gives the technique in our words, what it changes on a list of
agents with commands, times and states, one instruction the design agent can
be tested on, the source's class, and how well the method is supported.

### 1. Write down the reader's questions before drawing

The maker treats a screen that informs as a graphic first and an interactive
thing last. Before any control is chosen, write down what the reader wants to
learn, compare and decide. Put enough on the page to answer those questions
without opening each item. Lay the main comparison along the two axes of the
page, and cut the data down to what matters by using the present moment and
the reader's last choices. The page should be at least as good as a good
printed timetable (S1).

- *On Running:* the questions are which agent needs me, what each is doing
  now, how long it has run, and what it costs the computer. Agents become rows
  against one shared time axis, with time already passed shaded. Opening a row
  is no longer needed for those four answers.
- *Instruction:* the mockup is preceded by at most four reader questions. A
  person who has not seen the screen answers every one from the 1440 px picture
  without clicking. A question that cannot be answered is a failed draft.
- *Class (b).* Long practice, argued through worked redesigns; the maker ran no
  test.

### 2. Do a first pass too coarse for detail

First name the places and what a person can act on in each, joined by arrows,
with no layout at all. Then sketch with a marker so thick that small parts
cannot be drawn, compare several arrangements, and only then list the elements
that survived (S11).

- *On Running:* a screen that came out too full usually gained its parts
  before its structure was settled. A coarse pass forces the choice of the few
  regions (needs you, working, finished, the computer) before badges, chips and
  icons are drawn.
- *Instruction:* the design agent hands in a coarse picture first: blocks and
  labels only, with no element smaller than one text line. It lists every
  element it adds afterwards and the question from method 1 that each one
  answers. An element without a question is removed.
- *Class (b).* Long practice. Single source; no study found that compares
  coarse-first with detail-first.

### 3. Test with the worst data a real user would produce

Demo data quietly makes a design look good. Replace it, value by value, with
the worst realistic case or the real limit from the schema: long names, very
short names, missing optional fields, a count of exactly one, an empty list,
a thousand rows. Show the demo and the worst case side by side. Neither
source names truncation; they test long names and labels (S2, S3). Our
conclusion from that: choose truncation per field, cut in the middle when
items differ at their ends, as paths and branch names do, and never cut a
number that people compare.

- *On Running:* branch names that differ only at their end, a command of
  several hundred characters, an agent with no port, elapsed times of zero
  seconds and of 26 hours, one agent, and forty agents.
- *Instruction:* every Running mockup comes with a worst-case version made
  from those values. Two branches that differ only at the end stay
  distinguishable, no figure is cut, and no row grows taller than the others.
- *Class (a), MIT.* Long practice by the makers.

### 4. Keep the target still

When a label, count or icon changes, watch the things around it rather than
the thing itself. Reserve room for the widest state that can come, for example
by stacking every possible label in one cell. Equal-width figures are not
enough on their own: a time going from 9:59 to 10:00 gains a digit, so reserve
the widest format (S3).

- *On Running:* elapsed times tick and states change every second. If any
  neighbour shifts, the whole list shimmers and looks busier than it is.
- *Instruction:* in a one-minute recording of a live list, no element's box
  moves when another value changes. This holds across the changes from 9:59 to
  10:00 and from 59:59 to 1:00:00, and when a state word is replaced by a
  longer one.
- *Class (a), MIT.* Long practice.

### 5. A small scale on one spacing unit, with space as punctuation

The road sign manual measures every dimension in one unit, a quarter of the
height of a small letter. It uses one letter size per sign, and it keeps a
number closer to its unit than one word is to the next. Lines of one message
touch, and two messages get a fixed gap; the manual calls spacing the sign
designer's punctuation (S4). A graphic designer's free book derives the grid
from the content and warns that a very small module helps least; its contents
list type size relationships, contrasting sizes and rules, sections the check
did not read (S6). The rule of two text sizes and no surface inside a surface
of the same kind is our own conclusion, not a quotation of either source.

- *On Running:* fewer sizes and fewer boxes give a calmer first look. The
  structure comes from gaps of two known sizes, not from cards inside cards.
- *Instruction:* the scale sheet holds at most two text sizes and one code
  size. Every gap is a multiple of one base unit, with one gap size inside a
  row and one between groups. No surface sits inside another surface of the
  same kind.
- *Class (b).* Long practice: the sign rules are national standards, the book
  the maker's own canon. S4's licence is for a person to settle.

### 6. Give every movement a role, and put every animation on trial

List every element that moves when one event happens, and give each a role:
lead, support, decoration or still. If two want to lead, the hierarchy is wrong
and motion will not fix it. A container has one entrance, and its contents do
not stagger as well. An item that leaves gives up its space at once, so its
neighbours close the gap as it fades. Then put each existing animation on
trial. Delete it if a key triggers it, if people see it a hundred times a day,
or if it moves data that people are reading without the value having changed
(S2). Give each data item a stable key, so that a row that stays moves to its
new place instead of being redrawn as another (S12).

- *On Running:* only a change of state moves a row, keyed by the agent. Ticking
  times, new output lines and hover do not move anything.
- *Instruction:* each state change in the build sheet has a motion table with
  exactly one lead and a list of what does not move and why. A movement that
  no event in the table explains is deleted.
- *Class (a), MIT,* for S2; S12 is (b). Long practice. The earlier research
  holds the measured studies of motion.

### 7. Word-sized figures beside their numbers, labelled directly

A sparkline is a graphic the size of a word, set next to its number. One small
accent ties the latest value to the figure, and a grey band shows the normal
range. The source criticises scaling each line to its own minimum and
maximum; a shared scale is our inference from that, and frames and tinted backgrounds add clutter. The test asks
whether the strongest visual effect carries content (S7). A bullet graph shows
one bar for the value, one or two short marks for comparisons, and ranges as
intensities of one hue, ideally three and at most five (S8). Design figures
so that they need no legend, and use a greyscale rendering to test that
redundant cues still tell groups apart; the same book also recommends a
colour-vision simulator (S9). Colour schemes come
in three kinds: sequential, diverging and qualitative (S10).

- *On Running:* processor and memory per agent become a small bar with a mark
  for its usual level, not a gauge or a card of numbers.
- *Instruction:* every resource figure fits within the height of one text line
  and stands beside its number. Rows share one scale. Ranges use at most three
  shades of one hue, with no frame and no legend. The screen still separates
  every state when rendered in grey.
- *Class (b)* for S7, S8 and S9; S10 is (a), Apache-2.0. Long practice. The
  greyscale check is a rule that is easy to apply; the rest is opinion backed
  by the makers' long use.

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

- **Installing a maker's skill files as they are (S2).** Several files tell
  the agent to introduce itself with the maker's name. That would break our
  naming rule and could read as an endorsement. Text in those files is data,
  not instructions. Adapt the ideas in our words, or copy code only with the
  MIT notice.
- **Asking for anyone's style, or wearing a named persona.** This risks
  impersonation and implied endorsement, and the brief gains nothing from it.
  Credit stays in this file's source table.
- **Copying text, figures or images from S4, S6, S8, S9 or S14.** Free to read
  is not free to copy. S9 and S14 are under non-commercial licences, and S9's
  also forbids derivatives.
- **The sign alphabet and the sign figures in S4.** The typeface and the
  drawings are separate works; only the spacing ideas are taken.
- **S13.** The page refused the reader, so nothing was taken from it.
- **Used only outside Running.** Explorable explanation patterns (S15, public
  domain) fit onboarding, and a perceptual colour space (S16, code under a
  free licence) fits token work. Neither changes the Running list.

## What stays unproven

- No source tested any of these methods on a screen of agents at work. The
  instructions are ours.
- The coarse first pass rests on one source (S11).
- Which licence governs S4 is for a person to decide.
- A citation check on 2026-12-21 found 13 of 13 licence claims and 5 of 12
  content claims fully supported; the other 7 were partly supported and are
  worded above as far as the sources go. Sections of S6 and S9 were not read.
- S6 is the maker's book, hosted by his university centre. No licence or
  sharing notice was found on the pages read, so only its ideas are used.
- What would settle the ranking: draw the Running list for one recorded
  session twice, once with methods 1, 2 and 5 and once without. Show each to
  six developers for five seconds, and count how many of the four questions
  they answer.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Magic Ink](https://worrydream.com/MagicInk/) | Bret Victor, 2006-03-15 | 2026-12-21, part | no licence seen; ideas only | Questions before controls; axes for the main comparison; context cuts data | ours | asserted |
| S2 | [Skills for designers and engineers](https://github.com/emilkowalski/skills) | Emil Kowalski, 2026-12-17 | 2026-12-21, part, api | MIT | Roles for moving parts, trial of animations, worst-case data | ours | asserted |
| S3 | [Make interfaces feel better](https://github.com/jakubkrehel/make-interfaces-feel-better) | Jakub Krehel, 2026-12-18 | 2026-12-21, part, api | MIT | Keep neighbours still; reserve the widest state; test breaking content | ours | asserted |
| S4 | [Traffic Signs Manual, chapter 7](https://assets.publishing.service.gov.uk/media/5c78f8c7e5274a0ebfec719c/traffic-signs-manual-chapter-07.pdf) | UK Department for Transport and others, 2019 | 2026-12-21, part | Crown copyright; the PDF allows non-commercial research and study; ideas only | One unit for every dimension; space as punctuation | ours | rule |
| S5 | [Traffic signs manual, publication page](https://www.gov.uk/government/publications/traffic-signs-manual) | UK Department for Transport, 2019-03-18 | 2026-12-21, part | Open Government Licence v3.0 except where otherwise stated | The licence that conflicts with the PDF's own notice | ours | rule |
| S6 | [The Vignelli Canon](https://www.rit.edu/vignellicenter/sites/rit.edu.vignellicenter/files/documents/The%20Vignelli%20Canon.pdf) | Massimo Vignelli, undated | 2026-12-21, part | no licence seen in the pages read; ideas only | Grid from content; small modules help least | ours | asserted |
| S7 | [Sparkline theory and practice](https://www.edwardtufte.com/notebook/sparkline-theory-and-practice-edward-tufte/) | Edward Tufte, 2004-05-27 | 2026-12-21, part | no licence seen; ideas only | Word-sized figure beside its number; normal band; against per-line scaling | ours | asserted |
| S8 | [Bullet graph design specification](http://www.perceptualedge.com/articles/misc/Bullet_Graph_Design_Spec.pdf) | Stephen Few, 2013-10-10 | 2026-12-21, full | copyright notice, no grant seen; ideas only | One bar, one or two comparison marks, ideally three shades of one hue | ours | asserted |
| S9 | [Fundamentals of Data Visualization, source](https://github.com/clauswilke/dataviz) | Claus O. Wilke, undated | 2026-12-21, part, api | CC BY-NC-ND 4.0 in the README, 3.0 US in the licence file; ideas only | No legend needed; greyscale test for redundant cues | ours | asserted |
| S10 | [ColorBrewer](https://github.com/axismaps/colorbrewer) | Cynthia Brewer and Mark Harrower, undated | 2026-12-21, part, api | Apache-2.0 | Sequential, diverging and qualitative schemes | ours | asserted |
| S11 | [Shape Up, chapter 4](https://basecamp.com/shapeup/1.3-chapter-04) | Ryan Singer, undated | 2026-12-21, part | copyright 37signals, all rights reserved; ideas only | Places and actions before layout; thick-marker sketch | ours | asserted |
| S12 | [Object constancy](https://bost.ocks.org/mike/constancy/) | Mike Bostock, 2012-05-16 | 2026-12-21, part | no licence seen; ideas only | A stable key per item, so rows move instead of being redrawn | ours | asserted |
| S13 | [Typeface mechanics](https://frerejones.com/blog/typeface-mechanics-001) | Tobias Frere-Jones, undated | 2026-12-21, refused | the server refused the reader | Nothing | none | none |
| S14 | [The Shape of Design](https://shapeofdesignbook.com/) | Frank Chimero, undated | 2026-12-21, part | CC BY-NC-SA; ideas only | Contents only; reflective, no method used | none | none |
| S15 | [Explorable explanations](https://blog.ncase.me/explorable-explanations/) | Nicky Case, 2014-09-08 | 2026-12-21, part | dedicated to the public domain | Patterns that fit onboarding, not Running | ours | asserted |
| S16 | [A perceptual color space](https://bottosson.github.io/posts/oklab/) | Björn Ottosson, 2020-12-23 | 2026-12-21, part | code public domain or MIT; text no licence seen | Fits colour tokens, not Running | ours | asserted |
