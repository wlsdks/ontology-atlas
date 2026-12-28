---
title: My constellation
doc_type: feature
status: current
area: harness
routes: [/my-constellation]
---

# My constellation

### `/my-constellation` — My constellation

The last tile of a codebase folder's rail, in a group of its own, by `G I` (decision `a40bdba8`, "A person has a
constellation of their own", 2026-12-28).

**One sentence on what this screen does**: shows one person the days they worked with agents over a year, and how far
their abilities went beyond their own first record.

Every figure comes from one read, `agent_work_year` (`src-tauri/crates/agent-harness/src/work_year.rs`): counts from the
Git history of the repository and from what Harness › Improve stored of past conversations. The page stores and sends
nothing, and shows no name, address or commit subject.

- **Days.** 53 columns of seven days, Monday first, the last holding today. A day with a commit that names an agent, or a
  conversation begun, wears one of four steps by the quartiles of the person's own days; Moru sits on today. Pointed at
  or focused, a day says its date, its commits and its conversations, or that there is no record, never a 0. The grid is one Tab stop: up and down
  move by a day, left and right by a week, Home and End to the first day and today. The date carries its year only where
  the grid holds that month and day twice.
- **Abilities.** Splitting work, reaching wide, teaching, few words, growing the map and long runs, each with its first
  record and its best. The first record is the first week, Monday to Sunday, with three days of any record and
  something counted; the best is the greatest week from there on. For the three abilities of conversations it is the first
  such week that begins on or after the day the conversations are known from, since Improve forgets old ones one by one. A corner's place is `.32 + .68 × log2(best / first) / log2(largest ratio, at
  least 8)`. The shape has as many corners as there are abilities to tell; with one or two there are rows alone.
  A week in which most conversations tell no time, as older agent programs wrote none, is no first record of long runs.
  Teaching and growing the map count what the project holds, whoever wrote it.
- **What is missing.** An ability without a source is not drawn. A quiet line says why commits or conversations are not
  counted (no Git repository, no Git user, Improve off or never run, a computer other than a Mac), with a door to Improve
  where its switch would help, or Try again where the read broke off. Where neither source told a week, the title says
  that no day could be counted, never that there was none.
- **What is counted.** The foot line names the agents whose commits count and the days between which conversations are
  known. A conversation counts once, on the day it began, so the later days of a long one show no record of it.
- **Reading.** A read can take several seconds. The page's shapes stand still meanwhile, and leaving and coming back starts
  no second read. An answer of today without gaps is shown as it is for ten minutes; otherwise opening the page reads again,
  at most once a minute, with the older year still shown. A window that comes forward reads at most once in ten minutes, and
  once on a new day. A read that fails, or breaks off at a source an earlier one told, leaves the earlier year in place with
  its date and Try again.
- **No score.** Score and rank are a later slice of the decision, and nothing here hints at them.
