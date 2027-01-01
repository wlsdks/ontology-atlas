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

Every figure comes from one read, `agent_work_year` (`src-tauri/crates/agent-harness/src/work_year.rs`), and
`agent_work_year_so_far` tells the days it has met while it goes, from memory: counts from the
Git history of the repository and from what Harness › Improve stored of past conversations. The page stores and sends
nothing, and shows no name, address or commit subject.

- **Days.** 53 columns of seven days, Monday first, the last holding today. A day with a commit that names an agent, or a
  conversation begun, wears one of four steps by the quartiles of the person's own days. The months stand under the weeks.
  Pointed at for a moment or focused, a day wears a ring and its words stand on the ledge over the weeks: the date, each
  agent its commits name with their number, and the conversations begun, or that there is no record, never a 0. A commit
  that names two agents counts for each, so the parts may add up to more than the day's commits; its step counts it once.
  The grid is one Tab stop: up and down move by a day, left and right by a week, Home and End to the first day and today.
  The date carries its year only where the grid holds that month and day twice.
- **Moru on the ledge.** He stands over today, never on a day. He goes to the week of the day a person points at or
  reaches by key, a new week turning him from where he is, and a second after they leave he walks home. The words stand on
  the side he does not come from, or on the other where there is no room; where neither side holds them, as
  beside an open conversation, they wrap, shorten the date and leave the marks to name the agents. While the year is read he
  reads at today; the title says what the page counts, and only a read longer than a second says that it reads. The
  first time a folder's year is read after Atlas started, each day lights up as its commits are met, from today back,
  and a day nothing is known of yet stands fainter than one without a record. The number and the agents come once every
  day is known, and the abilities last, their shape growing out to its corners; until then their heading stands alone,
  since how many there will be is not known. Nothing moves for any of it (`app/styles/motion-year.css`); once the year is
  here a key, a press or the wheel ends it, and reduced motion fades it in at once. Resting he moves as the standing Moru does, unless Rest
  movements are off. He stops while the window is hidden or the year is off screen; with reduced motion he stands at the week at once.
  Code: `src/features/moru/ledge/`.
- **The door to the conversation.** There is one Moru: while he stands on the ledge the one at the end of the title bar
  is not drawn, and he is that button, with its name, its words, its dot and its card for a request. A press or Enter
  opens the conversation, also while he walks. While it is open he sits in its panel and the ledge is empty; as it closes
  he is back on the ledge, one fading as the other comes. His menu has no size and no place there. Where no year is drawn,
  or once he is scrolled out of view, he stands at the end of the title bar as on every page. The focus goes with him. A page that draws him says so through
  `src/features/moru/model/page-place.ts`; the talk (`src/app/talk/moru/`) asks nothing about which page it is.
- **Agents.** With two or more agents in the year their names stand beside the title, each with its days. A press dims the
  days that do not name that agent, and a second press brings them back. Nothing keeps the choice.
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
- **Reading.** A read can take several seconds. What is known stands meanwhile, and leaving and coming back starts
  no second read. An answer of today without gaps is shown as it is for ten minutes; otherwise opening the page reads again,
  at most once a minute, with the older year still shown. A window that comes forward reads at most once in ten minutes, and
  once on a new day. A read that fails, or breaks off at a source an earlier one told, leaves the earlier year in place with
  its date and Try again. While Git has no name for the person each opening and each return of the window asks, and the
  line that says so leads to Git's form for it; where the code is another repository than the one Git shows, it names
  the terminal commands.
- **No score.** Score and rank are a later slice of the decision, and nothing here hints at them.
