---
title: "Press the page and prove it: a browser beside the agent that leads to the map"
doc_type: spec
status: draft
area: agents
date: 2026-12-25
decisions: [bb8b6127-db6e-46df-a1e8-2869e4d602df]
---

# Press the page and prove it: a browser beside the agent that leads to the map

## Decision

**Build, first slice small and whole, after one day of measuring on a Mac.** The page a person develops opens beside the agent's terminal. They press the part they
mean; Atlas says which file draws it and which place on the map it belongs to, with what was decided there, and hands their sentence to the agent. When the agent
stops, **Atlas, not the agent, takes the picture again** and says what changed. A browser alone would only catch up: four other tools have one.

| Asked for (the owner, 2026-12-25) | Where it went |
|---|---|
| An agent browser inside Atlas | slice 1 for the person, slice 3 for the agent |
| Works without Chrome, and on Linux | the engine Atlas already draws itself with, nothing to fetch; Linux and Windows are slice 2 |
| Made by us, no licence or policy issue | *Engine*: no browser is shipped, fetched or controlled |
| For people who use other agents | slice 3: three tools in Atlas's own MCP server, the same for every agent |
| Room for computer use later | *What computer use can share* |

## Person and moment

A developer who has asked an agent to change a screen, with the dev server running and a browser window somewhere behind.

- *Request*: the table above. *Belief*: that saying **where** costs them more than saying what. **No episode found.** No policy brief was read, and the planner's three places
  were not walked; decisions were searched by hand.
- *Rule already decided* (`docs/PRODUCT-DIRECTION.md`, v13): a producing agent never verifies its own work. Today its "done" is all a person gets about a screen.

## Today

Read at `4b846725`.

- Atlas has no browser. Its window refuses every address but its own pages (`src-tauri/src/app_shell/own_pages.rs`), and links open in the system's browser.
- It knows which TCP ports listen, in which folder and for whom (`src-tauri/src/work_status/load/ports.rs`), so a task's dev server can be found without asking.
- A task knows its changed files and the concepts that cite them (`src-tauri/crates/task-changes/src/overlap.rs`).
- The MCP server is a program the agent starts. It reads and writes the map's folder; **it has no way to the running app**. Slice 3 has to build one.

## Problem and alternatives

The person describes a place in words, the agent guesses the file, and nobody but the person looks at the result.

| Way | Gives | Costs | Verdict |
|---|---|---|---|
| Nothing; the agent's own browser tool | no build; Claude's and OpenAI's desktop apps have one | differs by agent, no map, the agent proves itself | loses, but stays usable beside this |
| A Chrome kept out of sight, its picture drawn in a panel | Chrome's own drawing | needs Chrome, or a download nobody maintains for this use; lists, sharpness and typing have to be rebuilt | loses ([research](../research/2026-12-25-which-engine-shows-the-page.md)) |
| Chrome in a window of its own | smooth and true | not inside; needs Chrome | the way out if slice 0 fails |
| Chromium built into Atlas (Tauri 3, alpha) | one engine everywhere | hundreds of megabytes; not stable | asked again when it is |
| **The system's engine, a second view in Atlas's window** | nothing to install, native scrolling and typing, on every system Atlas runs on | on a Mac it draws as Safari does; Atlas's menus cannot stand over it | **chosen by the owner** |

**The belief that would sink it:** that a press leads to the right place. Measured: in dev builds of React 18 and 19, Vue 3 and Svelte 5 a press gives the file. From the file to one place on
this repository's map only 54% of 1,089 screen files lead, nearly all through their folder, and that was not read for being right. *Probe, before slice 1:* 40 parts drawn at
random; a reader who does not see Atlas's answer names the place. *Pass:* the place shown first is right in 28, or among the three offered in 36. Below it, slice 1 names the file and offers places without a first one.

## Engine

- A second native view, made with `wry`, the library Tauri itself uses, not with Tauri's `unstable` feature. It gets no Tauri bridge, so a page has no door to Atlas's commands. This
  type-checks for macOS; it has not run there.
- **Addresses:** `http` and `https` on this computer only, checked at every navigation and in every frame's top page. Any other link goes to the system's browser.
- **Sign-ins** are kept per project in a store of their own, away from the person's browser and other projects. **Forget sign-ins** empties it.
- **While an Atlas menu or question has to stand over it**, the view is replaced by its last picture.
- **At rest nothing:** no view until the page is asked for. Out of sight for 60 s, it gives way to its last picture and its process ends; with the window closed there is none
  ([Atlas at rest](2026-12-25-atlas-at-rest.md)). One view at a time. *This Mac* names it as "the page you develop", apart from Atlas itself.

## Flow

1. When a dev server starts in the task's folder, a **Page** button appears in the task's head. Nothing opens by itself.
2. When they press it, the page stands beside the terminal. They use it as in any browser.
3. When they turn on **Press to map** and press a part, its outline stays, and a card says: what it is, its file and line, its place, and what was decided there. The file is said as a
   fact. The place says **probably** unless the file itself is cited; pressed, it offers the others, and a choice is remembered for that file on this computer.
4. When they write what to change and press **Hand over**, Atlas takes the picture before, and the sentence goes to the task's agent as it is, then what was pressed, marked as data read
   from the page. **What goes along** shows that text whole.
5. When the agent stops, Atlas waits until the page is still (at most 5 s), finds the same part again, takes the picture after, and says one of four things: only that part changed; other
   parts changed too, and where; nothing changed; the part was not found again. It never says "fixed".
6. When they press **Keep with the task**, both pictures stay with it. **Hand over again** starts from the new picture.
7. When the agent is wrong about being done, step 5 says that nothing changed. When Atlas cannot tell that the agent stopped, **Take it now** does step 5.

**What moves by itself.** Before the hand-over Atlas takes two pictures a moment apart; what differs between them (a clock, a spinner, a film) is left out of the comparison, and the card says so when that is over a tenth of the page.

**Where it stands.** On the right in Work, in the place of the changed files, which stay one press away; under 1288 px it takes the terminal's place and a press brings that back.

## With the other plans

- [The task as a conversation](2026-12-25-the-task-as-a-conversation.md): the page stands beside either view. The hand-over is sent by that plan's rules: never an Enter into a menu, never joined to words the person has not sent. If it cannot go, the text stays in the card.
- [Start a task from the map](2026-12-25-start-a-task-from-the-map.md): the place and its decisions travel in the same form.
- [Several projects at once](2026-12-25-several-projects-at-once.md): a page belongs to one task of one project; its sign-ins and its permission too.
- [The control tower](2026-12-25-menu-bar-control-tower.md): shows no page and opens none.

## The agent's hand (slice 3)

- Three tools in Atlas's MCP server: `look_at_page` (parts with role, name and value, as text), `act_on_page` (press, write, choose, go to a path) and `picture_of_page`. Any agent that
  speaks MCP has them; no agent needs a browser of its own. Others still get steps 3 to 7.
- They reach only the page of the task the agent works in, through a socket in Atlas's own folder that only this account can open, with a key given to that one task.
- **Asked once per project, for every agent**, so nobody is asked again for a second one. Each press is written into the task with the agent that made it. The question names the one thing Atlas cannot see: if the dev page is connected to real payments or mail, a press there is real too. *Looking only* is the other answer.
- Atlas never fills a password or card field. The agent's mark shows where it presses. **Stop** ends it at once, and so does the person's own press in the page.
- *Tried:* reading, pressing, writing Korean, ticking and choosing worked in React, Vue and Svelte forms and a common menu library, in a simulated page. *Cannot by script:* choosing a file, reading
  the clipboard, full screen, a look that shows only under a real pointer, pages of another site inside the page. Slice 0 tries real pointer events of the system for these; what stays impossible is answered as "the person has to do this".

## What a page may say to an agent

Text on a page is anyone's. It travels only as quoted data, at most 80 characters for a name, never as a sentence of Atlas's or the person's; the source is named; field values of type password are never read. The boundary is a mark, not a proof. That is why the hand reaches this computer's pages only, and why the person's sentence comes first.

## States

Website: none

| State | What the person sees | What they can do next |
|---|---|---|
| No dev server | `page.none`, and the last time it answered | start it in the task's terminal; type an address |
| It answers slowly, or with an error page | the page itself, whatever it shows; after 10 s `page.slow` | wait; reload |
| The page hangs or its process ends | `page.stuck`; terminal and Atlas go on | restart the page only |
| A sign-in on another site | `page.outside` | open it in the system's browser; use a dev account |
| Not on the map; no file found (a production build, another framework) | `page.offMap`; `page.noFile` with the part's words | pick a place; hand over with the picture and words alone |
| Out of sight | the last picture, dimmed, with its time | look again |
| Several servers in one folder | a list with port and script name | pick; the choice is kept for the project |
| Linux and Windows before slice 2 | no button | as today |

## Copy

| Key, under `page` | Where it appears | English (no content-designer has judged it) |
|---|---|---|
| `open`, `press`, `handOver` | task head; page bar; card | Page · Press to map · Hand over |
| `probably`, `chosen`, `offMap` | beside the place | probably · you chose this · Not on the map yet |
| `onlyThis`, `othersToo`, `same`, `lost` | result | Only the part you pressed changed · {count, plural, one {1 other part changed too} other {# other parts changed too}} · The page is the same · The part you pressed was not found again |
| `none`, `stuck`, `outside` | in place of the page | The dev server is off · The page has not answered for {seconds} s · This sign-in does not open in Atlas |
| `mayPress` | once per project, for all agents | May agents press in this page? |

## What computer use can share

Computer use has a plan of its own. Four parts are named here without the word page, so that it can use them: **what is shown** (a picture, its source, who acts), **the permission** (once per project for every agent, what they may touch, until
taken back), **Stop**, and **the before and after** (two pictures, where, what was compared). Two things are not shared: how a part is found and pressed, and the rule "this computer's pages only". A test of slice 1 keeps the four free of page types.

## Slices

| Slice | Alone it gives | Ends when |
|---|---|---|
| 0. One day on a Mac, no feature | the figures below | written into the research; a failed line changes the plan first |
| 1. **See, press, hand over, before and after**, macOS | the whole circle for one part of one page | criteria 1 to 5 |
| 2. Linux and Windows | the same page, press and pictures. Work starts tasks only on macOS today, so there the text is copied instead | criterion 1 on each |
| 3. Any agent's hand | the three tools, the one permission, Stop | own spec, own decision: a public MCP contract |
| 4. Ways to a state | the steps a person took are replayed before the picture after; phone and wide together; the same check in an installed Chrome | own specs |

**Slice 0, with its pass lines, fixed now** (guesses until measured): scrolling a long list 60 frames a second, as Safari does; typing Korean in a field and in an editor without a lost or doubled syllable; an `http` page
of this computer opens in the signed app; the view follows a drag of the divider without a visible gap; a picture in under 300 ms; closing gives back 90% of its memory within 60 s; Atlas's page stays usable while the view hangs; real pointer events reach it.
If scrolling, typing or opening fails, the fallback is Chrome in its own window, and the owner is asked.

**Measured the same evening** ([figures](../research/2026-12-25-which-engine-shows-the-page.md#tried-on-a-mac)): every line passed but the divider, twice, so the engine stays and the plan changes here. Slice 1 starts with the divider:
while it is dragged, the page's last picture stands in the page's place, and the live page comes back when it is let go. A picture takes about 4 ms; that this hides the gap is **not tried**. It is recorded again before anything else of slice 1 is built.

## Acceptance criteria

1. **The press finds the file.** Given the sample apps of the probe (React 18 and 19, Vue 3, Svelte 5), when the button's label is pressed, then the card names the file that draws it, and the line where the framework tells it. *New, in the built app.*
2. **The picture does not take the agent's word.** Given an agent that says it is done and changed only a comment, then the card says that the page is the same. Given a change that also moves another part, then that part is marked. *New.*
3. **Quiet pages stay quiet.** Given ten pages with a clock, a spinner or a film and no change, then at most one of ten is called changed. *New.*
4. **No way out.** Given a page that links, redirects or opens a window to another address, or calls Tauri's commands, then none is loaded in Atlas and no command runs. *New, beside the tests of `own_pages.rs`.*
5. **Nothing stays.** Given the page out of sight for 60 s, or Atlas closed or killed, then no process of the view is left and the rows of *Atlas at rest* hold. *New.*

## Mistakes, risks and what speaks against building it

- **Pictures can hold private data.** They stay in Atlas's own folder on this computer, never in the repository or the agent's text, and go with the task.
- **Safari's drawing is not Chrome's.** The card names the engine once. A fault that only Chrome shows is found in Chrome; slice 4 brings that check.
- **The lead is thin.** Orca already goes from a press to the file. What it does not do in its pages read here: name the product's place, what was decided there, and a proof the agent did not make. If the probe on places fails, two of the three are left.
- **People who build no web page get nothing.** On the owner's own product the page is an app; `pnpm dev` serves it on this computer, which slice 0 also tries.

## Forecast

50% that in the second week after slice 1 the owner hands over at least five changes by pressing. Read from the tasks' own log on that Mac.

## Owner question

None open. The owner chose the engine on 2026-12-25; the figures of slice 0 come back to the owner.

## Revisions

- 2026-12-25: first draft, after the engine was settled the same day.
- 2026-12-25: the permission holds for every agent of the project, as the owner chose for desktop apps, and the record names who pressed.
- 2026-12-25: slice 0 measured. The divider missed its line, so slice 1 begins with it; the pass lines stay as they were.
- 2026-12-30: a browser tab in Work came first, and differs in three points: it opens any http or https page, not only this computer's; its sign-ins
  last as long as the tab, not per project; and holes in the view let Atlas's menus stand over it, a picture only under a dialog or a dragged edge.
