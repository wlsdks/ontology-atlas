---
title: "Build output: Atlas clears what builds left behind before the disk fills"
doc_type: spec
status: draft
area: agents
date: 2026-12-25
decisions: []
---

# Build output: Atlas clears what builds left behind before the disk fills

## Decision

**Build.** The person sets one rule once: "Auto-clear build cache when space is low", below 200 GB. Atlas then clears Cargo's build output
without asking, first what the next build needs least. One button does the same on a press.

The owner asked on 2026-12-25 (translated): "it keeps piling up", the rule; "far too much rubbish", the button and the
rule; "I want shared caching later", "Room for shared caching"; "everything gets slow", not promised: nobody has
measured it.

**Where this departs from the request.** The rule slows the fall of free space; it does not guarantee the amount, and
the pile will still look large, because most of it belongs to work in progress. Wrong if the owner still deletes folders
by hand. **The strongest case against:** a script on the owner's Mac already does this, and one person has been
observed.

## Person and moment

A developer who hands changes to Claude Code or Codex (decision `1c8b10e1`). Several agents build at once, each in a
worktree, while they do something else. Atlas should make the disk something they no longer look after.

- **Episode**, 2026-12-24: the disk ran full, no command could start, and 14 of 65 checks failed for that alone.
- **Episode**, 2026-12-24 21:09 to 2026-12-25 00:23: free space fell from 523 to 324 GB. Atlas was not running.
- **Episode**, 2026-12-25 00:09: the timed clean-up script crashed, and nobody was told.
- **Belief**: other people meet this.

## Today

No policy brief was read; `pnpm decisions:find` stands in for it. Monitor › Resources shows no disk
(`src/views/work-status/ui/resources/ResourcesTab.tsx`). `ed30a160` allows acts on a press only, "never automatic".
`01b5d13d` moves build folders to the Trash, which frees nothing on a full disk, and is not built. **Clean up merged**
(`1607f967`) removes finished worktrees only. Closing the window ends Atlas (`src-tauri/src/lib.rs:833`).

## Problem and alternatives

| Way | Result |
|---|---|
| Status quo: the timed script | One Mac, no screen. It is slice 0 and the probe |
| A list where the person ticks folders | Dropped: it costs attention each time and does not stop the pile |
| Clear what was unused for N hours | Dropped: too much when there is room, too little when there is none |
| Switch Cargo's `incremental` off | Dropped: every edited build becomes about as slow as after a clear |
| Whole folders only, under an amount | Dropped: less space back, or many more builds from empty |
| **Under an amount: `incremental` first, whole folders second** | Chosen. Docker's build cache keeps a [minimum free space](https://docs.docker.com/build/cache/garbage-collection/) the same way |

**The belief that would sink this:** two steps give back enough, and agents rarely miss what went. *Probe:* slice 0 runs
this rule by script for three working days. *Pass:* free space never reads under 90 GB, and fewer than 1 in 5 folders
cleared whole is built in again within 2 hours. A day on which it cleared nothing does not count. If space fails, Later
1 comes first; if rebuilding fails, the hour is raised. The measurements land with pull request 1, in the engineer's note.

## The rule, and what makes it safe

**Two steps.** One: `incremental`, in profile folders (`debug`, `release` and so on) quiet for 10 minutes. The next
build is about 85 seconds slower, once. Two, only when that was not enough: the other build parts too, in folders unused
for an hour; the next build starts over. Longest quiet first. A folder that would return under 1 GB is never cleared.

A folder goes only if all of this is true just before it goes:
1. It is `target` beside a `Cargo.toml`, in a worktree Git lists, and no link. Git ignores it and tracks nothing in it.
2. The profile folder holds Cargo's lock file, and nothing was compiled in it for its step's time. That is read from the
   newest time of the profile folder, `build`, `deps`, `incremental`, the folders directly inside `incremental` and
   `.fingerprint`, and each `build/*/*/fingerprint`. A run that compiles nothing leaves no trace, so "unused" and "quiet"
   mean "not compiled in" everywhere here.
3. Atlas holds Cargo's locks until the delete is done. It opens the lock files and never makes or deletes one.
4. No program runs from inside the folder, and no `cargo` or `cargo-nextest` works in that worktree.
5. Only `incremental`, `build`, `deps` and `.fingerprint` go. Cargo's own notes go first, so a delete that is cut off
   leaves a slower build and never a wrong one. Installers, finished programs and a person's files stay.
6. For a person's press: the figure they pressed by counted it for this step, it is still that very folder (its device
   and inode), and it would return at most a tenth more than was counted. The rule shows no figure and is not asked.

**Two limits.** Output that `CARGO_TARGET_DIR` puts outside `target` is not found. And where it makes two worktrees share
one `target`, a run of doctests in the other one holds no lock and works in no folder of ours: only the time of its last
compile keeps the folder then.

## Slices

What a person gets first is **the rule with the button inside it**. The button reaches main one step earlier, as our own
test with somebody watching: a delete nobody pressed must not be the first thing the new code does. A screen never lands
before its engine. The days are an order, not a pace.

| Pull request | Holds | Owner files | Ends when | Day |
|---|---|---|---|---|
| 0. The script, no app | The rule above every 10 minutes; a Mac notice when it fails | `.claude/local/tidy/`, not in Git | Its log answers the probe | Running |
| 1. The rule as pure code | What may go, what goes next, free space. No delete | `crates/build-output`, `crates/machine-calls` | Each check taken out turns a test red | 1 |
| 2. The delete | Locks, order, no link followed. Nothing calls it yet | `crates/confined-files` | Criteria 1 and 2, with a real Cargo build | 1 |
| 3. The act door on a full disk | The line may come after the first delete, for output that is made again only | `crates/act-door` | A first press with a full disk works | 1 |
| 4. The app can clear | Finding the folders, the figure, the press. **First decision record. Security review**, reading 2 and 3 with it | `src-tauri/src/work_status/build_output/`, `surface-exceptions-workshop.md` | Criterion 3 | 2 |
| 5. The Disk block | Bar, figure, Clear; one name for Clean up merged | `src/views/work-status/ui/resources/`, `messages/` | Two real presses in the built app on the owner's Mac, and the builds after them pass | 2 |
| 6. The rule | Timer, amount, list, notice; a caller of its own in the log, allowed this act and no other. **Second decision record** | `src-tauri/src/work_status/build_output/watch.rs`, `crates/act-door`, the Disk block | Criteria 4 and 5; the caller has had its own security review | 3, once the probe is read |
| 7. While Atlas is closed | The same rule every 10 minutes. **Third decision record**: `docs/architecture/processes.md` 8.2 marks programs started at login down | `src-tauri/src/work_status/build_output/` | Atlas closed, space short, folders gone, line written | Next |

- **First record:** a delete in place of `01b5d13d`'s Trash, every listed worktree and not only hosted ones, and the
  line written afterwards on a full disk. A press is still needed, so `ed30a160` stands.
- **Second record:** overturns "never automatic" of `ed30a160` for build output only. The pile grows while nobody looks,
  and the next build makes all of it again. Signals, worktrees and branches stay press-only.
- A release between 5 and 6 carries the button alone. When 6 lands, the script stops, or Atlas would find nothing.

## Flow

1. When the person opens Resources, a Disk bar shows used (total minus free) and free. Atlas reads what step one would
   return, four folders at once, behind what the person waits for and without a lock. **Clear** works once the figure is there. The figure counts only
   files those folders hold alone, rounded down (to 5 GB above 20). An old one stays until the new one arrives.
2. When they press **Clear**, Atlas does step one at once, in the folders the figure counted and no other, reading each
   again first. **Stop** ends that clear after the folder being cleared, or before the first while it still waits for
   another clear, and goes away once the last delete is done.
3. When it ends, the line says how much free space grew, read from the disk. If that is under a tenth of the figure,
   Atlas keeps reading for 30 seconds before it says that it did not grow.
4. When step two would return 1 GB or more, the button offers it with its amount. When nothing is left, the button
   offers to clean up merged worktrees, if there are any.
5. When the person picks 100, 200 or 300 GB in the rule's list (25, 50 or 100 on a disk under 500 GB), Atlas checks each
   minute. Under the amount it clears one folder at a time until the amount is free or nothing safe is left. **Clear**
   goes away; the line says what the rule did last.
6. When nothing safe is left and less than half the amount is free, the figure turns amber on every tab and one Mac
   notice goes out, the next only after the amount was free again. Rule off: amber under a tenth of the disk.
7. When a build uses a folder, it stays. A build that starts during a clear waits, about 50 seconds for the largest
   folder (an estimate). When Atlas could not check for 10 minutes, the line says so.

## States and copy

Website: none. `build-output-copy.json`, handed over with this spec, holds the words in English and Korean until pull
request 5 moves them into `messages/` as `workStatus.disk`. {when} and {age} are Monitor's own time words. The pictures
are the designer's. Only the designer's panel of three has read the Korean; no content-designer has.

| State | Line | Note | Button |
|---|---|---|---|
| Reading, no figure yet | Measuring build cache | Your code and finished apps stay. Only the next build is slower. | Clear |
| Something for step one | About {size} GB of build cache to clear | The same | Clear |
| Clearing; then waiting for space | Clearing build cache | The same | Stop; then none |
| Ended, step two has 1 GB or more | {when} · {size} GB more free | Your code stays. The next build starts over. | Clear {size} GB more |
| Ended | {when} · Cleared build cache, {size} GB more free | Your code stays. | None |
| Free space did not grow | Cleared, but free space did not grow | Space can come back late, or other files were saved. | Clear |
| Something could not be deleted, and free space did not grow for it | Some build cache could not be deleted | As before the press | Clear |
| Failed | The build cache could not be cleared | As before the press | Clear |
| Nothing safe left | No build cache to clear | With the button: All in use or just used. Cleaning up worktrees keeps your code. Without: All in use or just used. Your code and finished apps stay. | Clean up {count} merged, or none |
| No `target`; Windows and Linux | No Cargo build cache in this folder; Clearing works on macOS. | None | None, and no rule row |
| Rule on, nothing done yet | Auto-clear on | Your code stays. Only the first build after a clear is slower. | None |
| The rule cleared last | Auto-clear on · {size} GB freed {when} | The same | None |
| Rule could not check | Disk not checked for {age} | Your code stays. | None |

- **Rule row:** Auto-clear build cache when space is low, with the choice at its end: Off, or Below {size} GB. **Its list:** What the
  next build needs least goes first, without asking. In this repository, while Atlas is open.
- **Toolbar and notice:** Disk {free} GB left. The notice adds: Atlas can clear no more. Builds may stop soon.
- **Message beside the notice:** Disk {free} GB left: no build cache left to clear, with **Show**.
- **Notice as the rule goes on:** Build cache auto-clear is on. Atlas tells you here when it can clear no more.

## Room for shared caching

No table of folders is stored: the compiler, the lock file, and what is outside or own code can be read from the disk
when a cache is built. Kept, one line per clear: tool, layout, profile, platform, compiler, fingerprint of `Cargo.lock`,
step, minutes unused, free bytes before and after, outcome, who asked; from pull request 6 also how soon the folder was
built again. No path, no repository name. **Must not be built now:** a shared build folder. The engineer ran one, and
one worktree ran the other's code while Cargo said "Finished".

## Out of scope

Stopping a build or removing a worktree: other acts. `node_modules`, Gradle, Xcode: each needs its own proof. A size or
row for each folder, a chart, a rule for each repository: the person decides nothing by them.

## Acceptance criteria

1. **Only Cargo's leftovers go.** Given a `target` with an installer, a finished program and a hand-made `notes.md`,
   when it is cleared, then only the named folders are gone. Given a folder replaced by a link after the check, then
   what the link points at is whole. *Rust test, new.*
2. **Nothing in use goes, and a cut-off delete harms nothing.** Given, each alone, a held lock, a test program running
   with all locks free, and a `cargo` process in that worktree, then the folder stays and the next one goes. Given a
   delete stopped after any number of files, when Cargo builds, then the program is right. *Rust test, new.*
3. **The figure is true, also on a full disk.** Given folders of known sizes, linked files and a clone, when nothing
   else writes, then free space grows by at least the figure. Given a log that answers "no space left" on the first
   press, then the folders go and the line is written afterwards. *Rust test, new.*
4. **The rule acts only under the amount, and in order.** Given 100 GB as the amount, when free space goes from 101 to
   99, then nothing goes at 101; at 99 step one goes first, and clearing stops at 100. A folder that returns 0.9 GB
   stays. With the rule off, nothing goes. *Rust test with a stand-in disk, new.*
5. **It never fails silently.** Given a check that cannot run for 10 minutes, then the line says so in place of the last
   good result. *Browser test in `tests/e2e/monitor-resources.spec.ts`, new.*

## Risks

1. **Agents write faster than any rule clears**, as in the replay. Changed: the switch promises no amount, the notice
   comes at half of it, and merged worktrees are offered next.
2. **Atlas is closed when it matters**, as on that evening. Changed: pull request 7 follows at once.

## Forecast

50 % that the owner still has the rule on 14 days after pull request 7 lands: the switch is on and the log holds a clear
made without a press. The lead reads both on 2027-01-31.

## Later

1. **Pieces no build reads, before step one**, once a day's saving is measured.
2. **Shared outside libraries between worktrees**, two weeks after pull request 7.
3. **Other tools' output**, each with its own proof, when one measured case holds over 20 GB.

## Guesses

Ten minutes, one hour, 1 GB, the amounts and half of one are choices from one night's figures. Pull request 7 rests on
`SMAppService`, which nobody here has tried. A full disk with local macOS snapshots was not tested.

## Owner question

None.

## Revisions

- 2026-12-25: a rule in place of a tick list; two steps and no promised amount, because whole folders gave back too
  little; the line names the GB a press returns, because every reader asked; the rule with the button inside it is what
  people get first. Switching `incremental` off was dropped: an edited build took 117 and 232 s in place of 18 to 33.
- 2026-12-25: the app's part lives in `src-tauri/src/work_status/build_output/`, beside the reads it uses: the structure
  test takes no new top-level module of the app. **Stop** is an operation of its own, `build_output_stop`. On a disk that
  is not APFS the read answers that clearing is not offered, because nothing there says what a file holds alone. When
  step two would return 1 GB or more before any press and step one would not, the button offers step two at once.
- 2026-12-25: the security review ran builds that moved only `deps` (Cargo 1.95) or a piece's `fingerprint` (1.100), so a
  folder built seconds ago counted as unused for three hours. Rule 2 now counts every folder a build writes in.
- 2026-12-25: more from the security review. A folder of which only a part could be deleted is told and logged as a part
  (`partly`), not as a failure; a read-only folder a build left is made writable and goes. Whether a `target`
  holds something Git tracks is asked of the disk, which alone knows which spellings are one folder. The log names a platform only when it reads as one.
- 2026-12-25: the figure is read four folders at once at the utility quality of service, not one at a time at background
  priority. In the built app the first figure took about 70 seconds at load 4, where the design had said 6 to 18.
  Measured on 14 `target` folders with 1.5 million files, warm, at load 4: one at a time 22 s at normal priority, 32 s
  at utility and 60 s in the background; four at once 8 s at utility and 22 s in the background.
- 2026-12-25: joined with the act door's one turn for each change (`docs/architecture/acts.md` section 3). A clear waits
  only for another clear, never for a change of the repository, because it can take minutes. Its log line holds the
  mark of its repository that nobody can read back. A quit is the door's own, and cuts a clear before its next file.
- 2026-12-25: the rule was built before the probe's three days were over, on the owner's word. Until then the script had
  run 58 times without a failed delete and had to clear 4 times: 37 `incremental` folders, 0 failed deletes. The 8 folders it
  looked at again after two hours had not been built in. That says the wait of 10 minutes is long enough; it does not say
  how often a person needs the rule.
- 2026-12-25: the rule holds for the repository it was switched on in and its worktrees, not for every repository Atlas
  ever opened: a person who switches it on sees one repository and cannot know what else would go. Two repositories may
  hold two amounts. **Stop** and **Check again** are gone while the rule is on. A stopped rule would begin again a minute
  later, so another amount or **Off** is what ends its clear; and Atlas looks again each minute, so a press to look adds nothing.
  The rule is no second kind of caller: `Door::by_rule` compiles only for an act whose output is made again.
- 2026-12-25: the security review of the rule ran it on made-up repositories. **Off** in the seconds before the first folder's
  turn did not end a clear, and a clear that was stopped, or whose space showed late or never, went on to whole folders.
  Now the rule and the grant are asked again before each folder, and whole folders go only after the first step ended by
  itself, 30 seconds passed and free space grew. The rule belongs to the repository, whichever worktree is open, and does
  nothing without the grant; the choice stays, since a grant not read yet looks like none. A try that did not help is told in the block, and a folder too small to clear is not begun again for a day,
  because each try costs two lines of a log that keeps only its newest part.
- 2026-12-25: a reader who had not seen the block could not say from its words that it deletes, what, or that it was on, and
  "build output" sounded like the finished app. It is **build cache** now, Cargo's own word, and the line starts with
  **Auto-clear on**. The owner asked that a clear of its own be told, so a message says it on whatever screen is open.
- 2026-12-25: the first try in the built app lost the choice at a restart: the watch looked before the grants were
  read. It begins after them, and no check removes a choice.
- 2026-12-25: the first notice sent from a fresh build never showed, so a first one about a full disk would not either.
  macOS holds back the first notice an app sends and asks for its permission instead, while Atlas counted it as told.
  Switching the rule on now sends a notice of its own, so the question comes then; and the app says it too, for a person
  who refused or has Atlas in front.
- 2026-12-25: a test on made-up folders showed that whole folders still went when none was needed, if the disk took longer
  than the 30 seconds to show what the first step freed. A look now ends once the first step cleared something, and whole
  folders wait for one that finds nothing left for it: they can go later than before, never more. The one real clear on
  record showed its space within 25 seconds. A disk that takes longer than the next look, a minute on, can still lose one.
- 2026-12-29: the owner picked no amount although they meant to, and asked whether the rule is easy to miss. In the built
  app it was: nothing in Settings or Command-K named it, the row's control looked like text, and on opening the
  panel said "No Cargo build cache" and hid the row (5 of 5 fresh walks). The page asks first about the map's folder,
  which holds no `.git` of its own, so no worktree was found; now the repository around it is read. The control has
  its frame, Settings and Command-K lead to it, and a message says that build cache piled up, again at each start until it is pressed or closed. First run does not
  ask: there is no cache yet, and it means nothing to a person without Rust. A repository
  is read and cleared only where it lists that checkout as its own: a copied worktree, or a folder whose `.git`
  file names somebody's repository, reached builds nobody granted. A worktree moved by hand shows none until
  `git worktree repair`.
- 2026-12-30: a press could take more than the page told, because the clear judged every folder afresh: a build of 40 GB
  that was too new for the figure went with the 3 GB beside it once its hour had passed. A press now names the reading
  it was pressed by, and rule 6 holds for it. A tenth more is allowed for each folder, so the whole press never returns
  over a tenth more than was told: copies deleted elsewhere and a small build make a folder a little larger, and leaving
  it for that would clear less than was asked. One that shrank goes. Atlas keeps the last two readings with worktrees
  and the last two without, for each repository, in memory; a press by another is refused, clears nothing, and the page
  measures again. So **Clear** waits for the figure. **Stop** names one clear: it ended whichever clear went on, the
  rule's too, and one that still waited for its turn began all the same. Whether another repository is on the same
  disk is told by its volume's device, no longer by an equal size; a second volume of one physical disk counts as
  another disk, although it shares the free space.
- 2026-12-30: one reading kept every folder of a repository that later readings offered. A `rustc` that ended after the
  programs were listed keeps its number until its parent waits for it, up to 2.3 ms on this Mac, and tells no folder;
  rule 4 then took it for a build that could be in any worktree. Atlas now asks for the list again, which leaves an
  ended program out, and asks one that still runs for its folder again for up to 200 ms. One that runs and tells none
  still keeps them all. That this was the cause of that reading is likely and not proved: its reason was not kept.
- 2026-12-31: with a map that stands apart from its code and no code folder linked, "No Cargo build cache" read as if it
  were said of the whole Mac. The line now names the folder it is about.
