---
title: This computer
doc_type: feature
status: current
area: git
routes: [/this-computer]
---

# This computer

**This computer** answers what keeps this computer busy: how full its cores and
its memory are, and which session, folder or program holds how much of them. It
is a tile of its own on the rail, among what is set up, and `g x`. It stands in
the installed app on macOS alone, since load is read nowhere else; an
address opened on another system says so.

Three views stand in the title bar: **At a glance**, **Chart** and **Table**. The
page opens at a glance the first time and then on the view left last. The
address names the view (`?view=overview`, `chart` or `table`), and changing it
adds no step to Back.

The bar at the foot of every screen raises a quick look at the same figures, a
panel over whatever is open; **See everything** there leads here. On this page the panel
does not rise, and a press on the bar shows the page at a glance. Work, the panel
and this page read through one reader, every 5 seconds while one is seen, so
their figures never differ. Nothing is read while the window is hidden, or while
the read is off in [What this screen reads](./work-status.md#what-this-screen-reads).

## At a glance

One bar for the cores and one for the memory, each as wide as the whole of it.
Its parts stand in a fixed order: each session in its colour with its number,
the agents of other folders, a program large enough to stand out, the other
programs, macOS and the rest, and what is left. As a reading comes, each
part slides to its new width; a new one opens from nothing in its own place and
one that ended closes there. With reduced motion they change at once.

A session's part says its cores or gigabytes and, where there is room, what most
of it is, such as **Rust build**. A name without room stands on the line under
the bar, which is always kept, so nothing below moves. A width near the
limit changes nothing until it is clearly past it.

A part's figures are counted another way than the computer's own, so a part is
cut where together they would pass it. The first reading has no cores yet, since a
rate needs two.

Under the bars stand the sessions with their programs, the commands they left
running in the background, the agents of other folders, the programs outside
every session, the ports and the disk. No load is known of a single
background command, and none is said.

## The chart

In a row over it stand this computer and every session, each with its cores, its memory and its last
fifteen minutes; the one pressed is charted.

Cores or memory over 5 or 15 minutes, for the whole computer split by session, or
for the one chosen. Until a span is chosen the time begins at the first reading and
grows to fifteen minutes, never shorter than one; a chosen span is shown whole, with **Recorded from** and
no line before the record. The record starts when Work or this page first reads the load, lives in
memory only and stays while the page is left; a failed read, a hide, or a stretch
of more than 12 seconds without a sample breaks the line, and the time the screen
was closed says so. Under the line: commands of 30 seconds or more, commits, waits
and tool uses for each 20 seconds; one session adds its failed steps and its
steps at the side. A peak names every session that held a quarter or more of it,
then the command that ran; it never says one caused it, and it skips commands
that only wait (`sleep`, `tail -f`, a waiting loop). A press on it holds the
crosshair there, and a session in it opens that session's chart at the same moment
and span. The plot is one stop for the keyboard: arrows move the moment, Home and
End jump, Escape lets go. **Table** gives the same values a minute a row.

## States

| State | What shows |
|---|---|
| No folder of code is known | the choice of one |
| The read is off | **Reading is off** with **Turn on**; the chart keeps its tool uses |
| A sample failed, or none came for 15 seconds | the last figures dim, with a word that they were not read; the chart breaks its line |
| Windows, Linux | no tile; the address says that load is not read there |
