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

- **Days.** 53 columns of seven days, Monday first, the last ending today. A day with a commit that names an agent, or a
  conversation begun, wears one of four steps by the quartiles of the person's own days; Moru sits on today. Pointed at
  or focused, a day says its date, its commits and its conversations, or that there is no record, never a 0. The grid is one Tab stop: up and down
  move by a day, left and right by a week, Home and End to the first day and today.
- **Abilities.** Splitting work, reaching wide, teaching, few words, growing the map and long runs, each with its first
  record and its best. The first record is the first seven-day week with three days of record and something counted; the
  best is the greatest week from there on. A corner's place is `.32 + .68 × log2(best / first) / log2(largest ratio, at
  least 8)`. The shape has as many corners as there are abilities to tell; with one or two there are rows alone.
  Teaching and growing the map count what the project holds, whoever wrote it.
- **What is missing.** An ability without a source is not drawn. A quiet line says why commits or conversations are not
  counted (no Git repository, no Git user, Improve off or never run, a computer other than a Mac), with a door to Improve
  where its switch would help.
- **Reading.** A read can take several seconds. The page's shapes stand still meanwhile; leaving and coming back starts no
  second read, an answer under ten minutes old is shown as it is, and an older one stays on the page while a new one is read.
- **No score.** Score and rank are a later slice of the decision, and nothing here hints at them.
