---
title: "Several projects at once: open a mixed folder, keep every map its own, draw the links between"
doc_type: spec
status: draft
area: map
date: 2026-12-25
decisions: [8706b03b-8524-40fc-ae93-1b8d7a5ce1f0]
---

# Several projects at once: open a mixed folder, keep every map its own, draw the links between

## Decision

**Build, smallest first.** The owner settled this plan on 2026-12-25 and had slice 1 started the same day. A person picks a folder that holds
many projects, often unrelated ones. Atlas shows what is there and opens what they keep ([the window for
it](2026-12-25-choosing-projects-in-a-folder.md)). Each project keeps its own map in its own repository. Tasks, terminals and what waits
stand in one list for all. Projects that make one product can be shown as a **group** on one map, drawn from its members, never saved.

| Asked for (owner, 2026-12-25) | Where it went |
|---|---|
| Pick a folder; projects are told apart, shown first and chosen; not always one product | the window's own spec, slice 1 |
| Managed together; terminals that work across projects, as in Orca and Herdr | *All projects*, *The right project*, slice 1 |
| Microservices bundled, opened together, analysed as a whole into one map | *The group's map*, slice 2 |
| How a person chooses, and how it looks | *Flow*; the pressable design was made beside this spec and is the owner's to judge |

**Where this departs from the request.** The whole is not analysed as one thing: each project is read alone and the readings are
joined. It gives the one map that was asked for, and a change in one service reads one service again. Wrong if joining misses links
that a reading of the whole would have found, on two real products.

## Person and moment

A developer who hands changes to Claude Code or Codex in more than one repository on the same day.

- *Request* (owner, 2026-12-25): the table above; and earlier that day, a map that points people and AI the way.
- *Episode* (record `96a5599f`): a task that asked for the person while another project was chosen read "running", so nobody knew.
- *Belief*: people with microservices want the links drawn. The owner has no such product.

Unrelated products of one person come first: the daily case. One product in several repositories is second, and the reason to choose
Atlas over another tool. A repository with several packages or worktrees is one project and needs nothing new.

## Today

Read in the code at `dc889937` on 2026-12-25. No policy brief was read; `pnpm decisions:find` stands in for it.

| Part | Knows more than one project? |
|---|---|
| Open folder, map, wiki, documents | One folder in a window (`open_vault.rs`, `by_window`); in it the Flat map can draw several projects (`c80cd8a5`) |
| Work | The list: **yes**, another repository's name only on hover (`WorkScreen.tsx:88`). New task, worktrees: the open project's (`:266`) |
| Harness, Review, Needs you, MCP server | One. A map that names several code folders gives Harness **none** (`use-harness-report.ts:68`) |

**What happens to a top folder now.** With no Git and more source files than notes it reads as code (`picked_folder.rs`, `is_code`),
so Atlas offers one map for everything in `<top>/atlas`. No repository holds that map, and Work can start nothing there. And
`docs/features/work-status.md` still says that Work answers "for one Git repository", which its list outgrew.

## Problem and alternatives

| Structure | What it gives | Why it lost, or won |
|---|---|---|
| A window for each project | Nothing mixes; almost free | Lost: nobody says which one needs the person, and no link is seen |
| One map at the top for all | One picture; the Flat map can draw it | Lost: it lives in no repository, two services write one file, unrelated work mixes, and one agent sees all |
| A repository of its own for the whole | A team can share it | Lost as the first step: a second truth that goes stale when a service changes. Kept as a later place for a group's name and members |
| **Own maps, joined** | Each map stays true with its code; a change reads one project; a person without access sees no more than before | Chosen. Cost: what neither side's code says must be asked or left open |

This keeps the record of 2026-08-02: a project has one source of analysis or none, and a group has none. Orca groups repositories but
draws no links; Herdr rolls its agents' state up to the project. Numbers and sources: [the research](../research/2026-12-25-finding-projects-and-links.md).

**What would sink this:** people do not have two projects under way at once; then slice 1 is a longer list of recent folders. *Probe,
before slice 1:* count the days of the last 14 with the owner's own commits in two or more repositories. *Pass:* 5. *Read:* 7
(*Revisions*). For slice 2, on two real products of other people, 9 of 10 drawn links are right by their word; else names only.

## All projects

- **Each project is its own map, drawn small**, side by side, with its name and its state in words: "AI waits for your answer", "AI is
  working". Who waits comes first. Pressing one zooms into it. This is the one place that shows all; Atlas already draws such pictures
  for its recent folders.
- **Lines appear by themselves** (slice 2) where the code of both sides proves that one uses the other, and nowhere
  else. A line changes nothing.
- **Seeing two or more as one map is offered, never done**: "shop-web calls shop-api in 5 places. See them on one map?" It widens what
  agents may read, so a person says it, and "See apart" takes it back. People can also put a group together without any line.
- **Depth for the whole day**: Command-K goes to any project or task by name; the same screen can be a list or a table by who waits.

**What an agent sees.** Its own project's files. Of members of its group also their map and what they offer, to read. Of other projects
nothing, not even names. Today a picked folder grants everything below it (`vault/grants.rs`); here each project gets its own grant.

## The right project

Working in the wrong project is the worst mistake this mode can cause, so its name stands wherever something acts:

- over every terminal: project, folder and working copy; a task's row stands under its project; a notice names it.
- New task asks for the project first. Inside a project it is chosen; from All projects nothing is, and Start waits for it.
  The button then says where: "Start in shop-api". The rules, the harness version and the account follow from the choice.
- An agent starts in that project's working copy and gets no grant for another one.

## The group's map

Atlas reads two lists out of each member's code: what it **offers** (routes, gRPC services, events it hears) and what it **needs**
(calls, events it sends), and joins them, with the group's deployment files where the code only names a setting. The lists are remade
at a commit and live in the app's derived index, never in Markdown, so nobody keeps links up by hand.

| Drawn as | When, and what the panel says |
|---|---|
| a whole line | both ends are proved: "from code", or "from deployment files", with the lines |
| a dotted line with "?" | only a run would prove it, one side only, or an address handed over in a request. The person says yes or no |
| a red line that stops short | a real call names a member, **all** offers of that member could be read, and this is not among them; else "?" |
| an open end | a call whose target cannot be told. Counted in the page's first sentence |

- **A person's answer** goes into the project that *uses* the other, in its own map, where its own review sees it.
- **Two members offer the same thing**: the name decides, then the folder, else a question. **Two commits**: each side names its own;
  work not yet merged is not drawn. **A service without code here**: its contract file (OpenAPI, `.proto`) can stand as a member.
- **Agents**, on a press, take what is left: where an open end goes, what a link is for. **Promise little**: on a sample with an answer
  key the first reader drew 9 of 23 pairs, a wider one 21, none wrong; code alone proves 13. The page never says "all links".

## Flow

1. After choosing, the person sees All projects and who waits. One project opens as today, with nothing added.
2. They press a project; its map opens as today. Members of its group stand at its edges as doors. Terminals and agents go on.
3. They press "See on one map"; the group opens: members, links, and one sentence on what needs a look. A link shows both sides' code.
4. They press a project there to add a link that is missing, or answer a "?" with yes or no. Each can be undone.
5. In Work, tasks stand by project, who waits first. Twelve terminals stays the limit for all.

## States

Website: none

| State | What the person sees | What they can do next |
|---|---|---|
| Empty: nothing open | "No project is open" | choose projects |
| Loading | small maps as each is read; tasks at once | anything on those that are there |
| Error: a project cannot be read or is gone | its name, the reason; the others go on | find it, or take it off |
| Partial: half the links found, the usual first result | "5 links found. Press a project to add one that is missing" | add a link |
| Partial: members without a map | a ring without a core; links from code all the same | make its map |
| Largest real case: 46 services, 92 linked pairs | at rest 8 lines and every broken one | press a service, or search |

## Copy

| Key, under `projects` | Where it appears | English (no content-designer has judged it; Korean drafts are in the design) |
|---|---|---|
| `group.offer`, `group.apart` | All projects; the group | {from} calls {to} in {count} places. See them on one map? Your files stay as they are. · See apart |
| `link.guess`, `link.cut`, `link.open` | link panel | {from} seems to use {to} · {from} asks for something {to} does not offer · Atlas cannot tell where this call goes |

## Mistakes and edge cases

- A group put together wrongly is taken apart in one press; every map stays as it was. An answer given wrongly has Undo.
- A turn of the built-in agent ends when another folder opens (`docs/features/map/agent-panel.md`), so slice 1 asks first.

## Speed and architecture

- **Only the project in front is held whole.** The others give a short summary: name, who waits, counts. Memory then grows with the
  number of projects, not with their maps. *Budget, proposed:* 40 projects add at most 20 MB and no Git read while hidden.
- **Looking** took 37 ms for 1,000 planted repositories and **joining** 0.5 s for 46 services in a prototype; reading 4,300 files took
  it 16 s. So the reader is Rust, goes by changed file and runs behind the person.
- **A local model** could later name a group, guess what belongs together and read open ends. All of this works without one.
- **What it asks:** a finder in `folder-answers`; an offers-and-needs reader beside `repository-survey`; the join as a pure rule crate.

## Slices

| Slice | Alone it gives | Ends when |
|---|---|---|
| 1. The window, All projects, Work by project, the right project | one place that says which project waits, and a task started in any | criteria 1 to 3 |
| 2. Lines between small maps; a group and its map, read only | the links of a product, and the broken ones | criteria 4 and 5 |

**Slice 1 in pull requests.** Each lands alone. Until the last one, every screen of it stands behind the build switch
`ATLAS_PUBLIC_SEVERAL_PROJECTS`, off unless a build names it, so a build of `main` shows none of it.

| # | What lands | Proof |
|---|---|---|
| 1 | this plan and the probe's figures | |
| 2 | the look into a folder: a crate of its own, `folder-projects`, that starts no program, and the commands that ask it | window criteria 1 and 5, on both planted folders |
| 3 | the kept choice: a grant for each chosen project alone, a moved one found, a new one offered | window criterion 4, in Rust |
| 4 | the window, with every case of its table | window criteria 2 and 3, in a browser |
| 5 | All projects as small maps, summaries only | the memory budget; no Git read while hidden |
| 6 | Work by project; New task asks for the project; the name over each terminal and in each notice | criteria 2 and 3 |
| 7 | the switch goes, with the documents, after a walk in the app with real folders | every criterion once more |

Later, each with its own spec: **answers saved in the calling project** (needs a record, as the public format gets a key; until then an
answer lasts on this computer only); **agents read what the neighbours offer**; **a task across two projects**, a worktree of each.

## Out of scope

Links between unrelated projects. A shared Atlas server. Anything added up across projects: a [harness
version](2026-12-25-harness-versions.md), a lesson and a [level](2026-12-25-level-that-goes-both-ways.md) belong to one project.

## Acceptance criteria

1. **The window** meets its own five criteria.
2. **The right project.** Given three open projects, when a task starts from All projects, then it cannot start before one is chosen, and
   its folder, terminal title, row and notice name that one; a file of another is refused. *Rust and browser test, new.*
3. **Nothing stops.** Given an agent at work in one project, when the person opens another, then its terminal goes on and its question
   stands first in the list with its project's name. *Browser test, new.*
4. **Links true.** Given the sample with its answer key, when it is grouped, then no line is drawn that the key forbids, each trap
   included, each link that only a run proves has its "?", and all 4 broken ends show. *Rust test, new.*
5. **One change, one reading.** Given 46 members, when one file is edited, then drawing again reads one member. *Rust test, new.*

## Risks

1. **The list says nothing**, as people report of other tools' sidebars. So who waits comes first and the rest folds.
2. **A wrong line is believed**, a red one above all: a probe called 39 sound paths broken. So red has the strictest rule of the four.

## Forecast

60% that the owner starts tasks in two or more projects from one Work list in the second week after slice 1, read in `started-work/`.

## What the owner decided

On 2026-12-25, as recommended (record `8706b03b`): 1. **Own maps**, seen together on request. 2. **All projects** as small maps; list and
table stay a press away. 3. **An answer on a link** is saved in the calling project's repository. 4. **First to build**: the window, with
tasks and terminals for all.

## Revisions

- 2026-12-25: first draft.
- 2026-12-25: a folder of unrelated projects is the main case; choosing got its own spec; small maps, lines by themselves, groups offered.
- 2026-12-25: the owner decided the four open questions as recommended.
- 2026-12-25: the probe changed its measure, and slice 1 starts. `started-work/` could not answer: Work opened to everyone that same
  day, so its records reach back 0 of the 14 days. Counted instead: the days on which the owner wrote commits in two or more
  repositories, without merges, by the day of writing. 7 of 14, against a pass of 5; the owner took it as the pass. The limit: part of
  those commits came from another computer, and a commit is not a task. The forecast is still read in `started-work/`.
- 2026-12-26: slice 1 is built and the switch is gone. Not built of it, and waiting for the control tower or a later slice: waits in a
  terminal on All projects (chats alone are told there), Command-K to any project, and the list and table views. Up to six projects stand
  as buttons in the task box, and more in a list. Amber on "All projects" means a lost project alone; other news has a grey dot.
