---
title: "The wiki that work writes: why the code is as it is"
doc_type: spec
status: current
area: library
date: 2026-12-29
decisions: []
---

# The wiki that work writes

**One sentence.** Open the Wiki and read, for each part of the code, why it is as it is and what went wrong there before, in words that agents
already wrote while they worked. Nobody types a page, presses to make one, or keeps it up to date.

## What the owner asked for

Said on 2026-12-28 and 2026-12-29, translated: a plain wiki will not be used and nobody will type into it; it should pile up while people work
with agents; only the essentials; stronger as it piles up, never garbage; good at once in an empty project and in one with tens of thousands of
documents; joined with Tickets and Git by itself; very comfortable. The first attempt left the Wiki and became a press in Harness. This one is the Wiki.

## The person and the moment

A developer whose agents wrote most of a module opens it a month later, to change it or to answer "why is it like this?". Today they scroll the
history of each file, or ask an agent, which guesses from the code. The words exist: each commit says why. Nothing gathers them by part, and most
of them speak of code that is long gone.

## The idea

A reason is shown **only while lines it wrote still stand in the code**. Git knows which commit each line of today's code came from. So:

- a page fills itself when work is committed, in any program, with Atlas open or not;
- when code is replaced, its old reason leaves the page by itself, and the new one takes its place. The page cannot rot and does not grow without end;
- the reason that made most of what stands comes first, so the essentials are the top of the page;
- nothing is stored. The page is worked out from Git and the tickets each time, so there is no second truth, and nothing to migrate or repair.

Measured before anything was built (`git blame -w` over the files each concept names, on 2026-12-29, one computer):

| Repository | Areas | Standing lines whose commit says why, median | Reasons in words per area, median | Commits that made half, median | Time per area, median (slowest) |
|---|---|---|---|---|---|
| this one, agents commit | 43 concepts | 99 % | 27 | 3 | 0.45 s (1.4) |
| memos (MIT), people commit | 16 folders | 19 % | 8 | 4 | 0.84 s (1.0) |
| hono (MIT), people commit | 16 folders | 14 % | 4 | 3 | 0.42 s (0.8) |

"Says why" is a message body of eight words or more, which a script can count and which is not proof of a good reason. Where people wrote only
subjects the page is thin, and says so.

## The first version

- **One page for each part.** A part is a concept with code; without a map, a folder of code.
- **Why it is this way**: the reasons still standing, the one that made most of it first: the first sentences of what the commit says, its day, how
  much of today's code it made, and the way to its change in Git. The rest of the words open in place.
- **What went wrong here**: the same, for repairs (`fix`), the newest first.
- **From tickets**: what agents decided, found and left there, where tickets exist.
- **The Wiki's first screen** opens on these pages: what recent work taught, and every part by its place. The pages people or agents wrote stay as they are.

Not in it: a model, a summary, a new file, a new tool for agents, text from pull requests on GitHub.

## The bar, set before building

| | Must be true | How it is checked |
|---|---|---|
| B1 | No chore: opening the Wiki on a repository with history shows pages after 0 presses and 0 typed words | Walk the app on this repository and on memos |
| B2 | Only what stands: replace the lines of a reason and it leaves the page; commit a new one and it appears without a press | A test on a real Git repository, and by hand in the app |
| B3 | True: each reason names a commit that `git blame` gives for the file, and its words are the commit's own | A test compares with Git; no word on the page is made up |
| B4 | The essentials first: a page shows at most 5 reasons and 3 repairs before a press for more | The screen |
| B5 | Quick: a page within 1 s at the median and 3 s at worst over this repository's concepts, the window never frozen | Timed in Rust and in the app |
| B6 | Empty and thin say so: no commit yet, no Git, only subjects: one plain sentence each, never an empty page or a false claim | Three folders in the app |
| B7 | A person who has not seen it says within 10 seconds what the screen is for | A fresh agent is shown the picture and nothing else; a stand-in for a person, and said so |
| B8 | It comes off cleanly: one crate, one operation file, one folder of the page | The list of files |

## Revisions

- 2026-12-29: first draft, after the measurement and before any code.
- 2026-12-29, built. What differs from the first draft:
  - Repairs stand by lines like the reasons, not by day.
  - The first screen tells the largest change of a part's newest day, each part once.
  - Search asks the whole history (`wiki_find`), not only what is on the screen: in the app "Codex" found
    nothing while hundreds of commits speak of it.
  - Where Git has nothing to tell and the folder has pages or sources, the Wiki opens on those.
  - "Back to parts" stands in the title bar of the pages, not in their list. "Show more" names no day.
  - While Git is read no count is shown: the answer comes whole, in about a second.
  - With a map only capabilities are parts, so a file that belongs to elements alone is in no part.
  - A folder without Git opens on its pages and sources, where there are files to add.
  - Moru stands on the first screen and on a part, as on every page without a talk of its own.
  - A change pressed on the first screen is brought into sight in its part, also when it tells no reason.
  - After one review of the code and one of the screen: a shallow clone's oldest commit is no reason, a line
    of brackets keeps none, the listing of a large repository is read whole, and Git that refuses every file
    is a failure instead of an empty page. One large change takes at most one and a half times its row.
  - Not done: search does not follow a file that moved, and a part that Git cannot read in 60 seconds starts
    anew at the next look. No repository with a very long history was tried.
- 2026-12-30, after the whole screen was drawn again and used on this repository:
  - The drawing of a part's code is gone, and the small pictures of the first screen with it. A press on it did
    nothing, and how much of the code a change wrote was hard to read. A row now says its lines, with a plain bar.
  - A group of more than six parts shows the three that changed last, with their day; before, a map of up to 60
    parts named them all by name. The order holds while the Wiki is on screen.
  - A part marked with a day opened on older reasons, because its rows go by lines. "Newest reason" above the rows
    names that day and leads to the change.
  - The form of the lines that Rust answered for the drawing left with it.
- 2026-12-30, the list and the page drawn again. The owner could not tell what the list was, nor
  part one reason from the next.
  - The list folds by domain, or by folder without a map; its days, "Show all" and the order by day are gone.
  - A part is titles beside the reasons they name, read whole, in place of rows that unfold. The bars, the
    column of lines, the two-line previews and the hash are gone; a reason says how many of its lines stand.
  - "Newest reason" is gone from a part: the first screen answers when something changed.
  - Not chosen: rows that unfold, with less in them, and one long page without titles.
  - Wrong if a person who opens a part cannot say within a minute why it is as it is.
- 2027-01-02, search follows a file that moved. A reason was looked for under the names its files had in its
  commit, so a renamed file hid it.
  - Git is asked once which files the whole history moved, and after that only about newer commits. The blame
    of today's file decides as before whether a line of the reason stands, so a wrong pair of names adds nothing.
  - A search is two questions. The first is the one from before, so its rows, their order and its time stay. Where
    a commit names a file that is gone, the page asks again, and adds what only a moved file leads to at the end.
    One question for both took 2.4 s in place of 0.8 s the first time, and pushed 2 of 400 reasons past the 20th place.
  - Measured in a debug build with 20 words, by folder, old and new in turns, six starts of three rounds each. In this
    repository (28,871 commits) 400 found became 415 and in hono 220 became 226, none lost, and the first answer
    was the old one for all 20 words in both. The first answer of a start took 1.02 to 1.16 s against 1.00 to 1.18 s
    here, and later ones 0.93 s in the middle against 0.93 s. All was told after 3.8 to 4.1 s the first time
    here and 2.0 s later; in hono after 0.22 and 0.13 s.
  - The first screen follows the moves since its oldest reason. Of its 41 rows here one names another reason, with
    1,104 lines in place of 36, and one part gave its row to another, where more of that change stands.
