---
title: "The Work list puts away what rests"
doc_type: spec
status: current
area: product
date: 2026-12-31
decisions: []
---

# The Work list puts away what rests

**One sentence.** A task that ended says so for an hour, then moves by itself into one line under its project, which says how many rest there and how many
results nobody has looked at.

## The person and the moment

Somebody runs twenty worktrees and works in three. Today the other seventeen stand in full, so the list scrolls and the three are hard to find. The switch
**Resting tasks** hides them all at once, and with them the word that anything is there. The owner on 2026-12-31: a task that ended a minute ago has to say
so first; when an hour went by without an answer it may move away, gently, with its time shown, and the hour should be the person's to set.

## What the owner chose

On 2026-12-31, from three drawn forms (one line under each project, one shelf at the foot, one word in the project's head): the line under each project.

## What happens

1. **A task ends.** Its row stays where it is and says when: "just ended", "12 min ago". Its second line says what waits there: files not committed, commits not merged.
2. **An hour later** (the time the person set) it moves into the line **7 resting tasks** at the end of its project. It moves only while Atlas is the front
   window and no hand is in the list, so nobody misses it and nothing leaves from under a pointer.
3. **The line** says on its right how many results nobody looked at, and nothing where there are none. A press opens it in place: the rows, the newest first,
   each with its age ("2 h ago", "3 days ago"). A row with files not committed says so on a second line. Opened or closed stays as it was left, for each project.
4. **It comes back** to its place the moment it works or waits for the person. Opened from the line it stays there, lit, so nothing moves under the pointer and the next one is where it
   was; closed over it, the line gives it its full row back.

## The rules

- **What rests:** a task whose agent is gone or idle, and nothing runs in it. One with a dev server or another command running keeps its row.
- **The clock** starts at the end of its last turn. For a result nobody looked at it starts when the list was first in view with the window in front after that
  end, so an hour away from the desk hides nothing. That start is kept while Atlas runs; after a start of the app it counts anew.
- **The open row** is not put away by the clock. One that was opened where it stands in the line stays there for as long as the line is open.
- **A failure** somebody looked at may go into the line, and is told there as failed: its mark, and **Failed** under its name. Its full row says so too.
- **Never put away:** one that waits for the person; one that failed or was cut off, until somebody looked at it; one with a word of its own
  in it (just taken off, not deleted, refused).
- **One resting task** needs no line that counts it: it stands as its own low row with its age.
- **Kept by the person:** the card of a task that is put away says so and offers **Keep in list**. A kept task is never put away, its card says **Stays in list** and lets it
  be put away again. The choice is kept like the list's others, by the ids of the task and its conversations, and goes with the task.
- **Never** goes on as today: every row stands in full.
- **Grouped by state** the same line stands at the end of **Resting**.
- **A project folded by hand** stays folded and counts as before.
- An agent in the opened line that asks something leaves it at once, also under the pointer: the line's place says it, and the row stands in its project
  when the hand is gone.

## The setting

In the list's own menu a group **Put ended tasks away** with after 30 minutes, an hour (the start), 3 hours, a day, never. It takes the place of the
switch **Resting tasks**, whose kept choice is dropped: nothing is hidden without a line that counts it.

## Left out

- A second list of all resting tasks across projects, and a search in it. Deleting from the line; the row's own menu has it once it is opened.

## Acceptance

1. With seven tasks at rest for more than an hour and three that are not, a project shows three rows and one line that says seven, and how many are unread.
2. A result that ended while the window was behind others keeps its row for the whole time after the window came to the front.
3. The row moves to the line without a jump: no frame interval above 50 ms, no single-frame leap, and under reduced motion at once.
4. Nothing moves while a pointer or the keyboard is in the list.
5. The line, its rows and the menu work by keyboard, and a screen reader hears the count and whether it is open.

## Revisions

- 2026-12-31: first version, before the build.
- 2026-12-31: added **Kept by the person**, which the approved drawing of the card shows and the first version left out.
- 2026-12-31, from the build: an end whose time nobody knows counts from when the list first showed it. A result nobody looked at wears the green check in its row
  also where files or commits are left, as drawn; the ring of what is left comes once it was read.
- 2026-12-31, after a designer used the build: a task opened from the opened line stays in it. Before, each one opened left the line and moved the others, so the next press under a still
  pointer opened another task. A failure stays told as one after it was looked at. The time setting stands over the list of projects in the menu, where many projects do not push it out of sight.
