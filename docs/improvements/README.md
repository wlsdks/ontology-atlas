---
title: Improvements
doc_type: index
status: current
area: process
---

# Improvements

Each file here describes one thing we made faster, lighter, more reliable or easier to work with:
what was wrong, what we did, what it saved and what it can miss. The reader saw none of the work.
`pnpm improvements:index` lists every file with its result.

Use one before you change the part it describes, so you know why it is the way it is. Use several
as the source for an article.

## When to write one

- A change that improves speed, memory, reliability or a way of working adds or updates its file
  here in the same change.
- One improvement, one file, also when it took several commits. A later change to the same thing
  updates the file. Git keeps the older text.
- Something we tried and dropped gets a file when the reason teaches something. Its `status` is
  `historical`, and the list says "no longer in use". When another improvement took its place, the
  `status` is `superseded` and `superseded_by` names that file.
- A routine fix, a rename or a saving too small to notice does not get a file.

```sh
pnpm doc:new -- --type=improvement --group=memory --area=map --slug=give-back-a-canvas
```

The folder is the group: `checks`, `app-speed`, `map`, `memory`, `agents-and-mcp`, `release`,
`reliability`, `architecture` or
`ways-of-working` (`IMPROVEMENT_GROUPS` in `scripts/lib/docs/doc-types.mjs`).

## The shape

150 to 350 words. `title` says in plain words what is now true. `date` is the day the change was
made. `result` is one line for the list: what it saved, or "not measured".

| Heading | What it answers |
|---|---|
| The problem | What a person or we noticed, with the figure; why it is so, and what shows that: shown, likely or unknown |
| What we did | The idea in words a non-specialist follows, then the one or two files that hold it |
| What it saved | Before, after, how and when it was measured, on which machine, how many runs |
| What we compared it with | The other ways, and why not |
| What it can miss, and when to go back | What the improvement does not see, and the sign to undo it |
| Where the idea came from | Links, and the licence if a tool is used |
| Commits or pull requests | Where the figures above can be checked |

Keep every heading. Where nothing is known, write one honest line: "Not measured", "The commit
names no alternative".

## Rules

1. **Own words.** Copy no text, code, configuration or picture from a source. Link to it. Adapted
   code follows [`third-party-code.md`](../engineering/third-party-code.md).
2. **Real measurements only.** Every figure comes from a commit body, a pull request, a spec or a
   record, and the last heading says which. Never round up and never estimate without saying so.
   When two sources disagree, use the later measurement and say that the earlier one differs.
3. **Say what the figure is.** Time on the clock and processor time are different. A busy machine,
   a single run or a synthetic folder is part of the result.
4. **Nothing private.** No person's name, no e-mail address, no home folder, no other company's
   confidential matter, nobody's own folder content. Name a security fix only by its class.
5. **Plain sentences.** One word for one concept, no idioms. Explain a term the first time.

## The list

`pnpm improvements:index` prints one line for each file, from its `title`, `result`, `date` and
`status`. The list is kept in no file: every new improvement would change it, and two branches would
meet there.

## The architecture series

From 2026-12-22 the code moves to a new structure, one small step at a time. A step is called a slice,
and [the plan](../architecture/migration.md) numbers them. Read in this order, the files tell it as one
story. A file says how things stood on the day it was written. This sentence is the current one:
every part is on `main`. Pull request #5112, which contains the closed #5032, #5056 and #5075, was merged on
2026-12-24, and so was #5136 with parts 21, 32 and the beginning of 33. The rest of 33 and parts 34 to 40, 42,
43, 49 and 50 came together from the branch `integration/architecture-acts-2` on 2026-12-25.

**Why.** Atlas is to gain a great many small features, built by agents side by side, and to drop some
again. The structure is for that, not for speed. Its parts were tried in small models first
([the proofs](../experiments/2026-12-22-architecture-joint-proofs.md)).

**The first repairs**, which needed no new structure:

1. [A stop reaches the right program](architecture/a-program-is-stopped-only-if-it-is-the-same-one.md): a number is not a name.
2. [An agent nobody can answer is ended](architecture/an-agent-no-screen-can-answer-is-ended.md): what a reload left behind.
3. [Windows keeps the same promises](architecture/windows-ends-and-writes-what-it-was-asked-to.md): stop, save, and "cannot see".

**One door for operations:**

4. [A question is described once](architecture/an-operation-is-written-in-one-place.md): the page's types come from Rust.
5. [A rule has a check](architecture/a-rule-of-the-structure-has-a-check.md): old offenders by name, and only fewer.
6. [A late read answers what it has](architecture/a-late-read-answers-what-it-has.md): from nothing after 30 s to most of it after 5.
7. [A wrong message does not compile](architecture/a-wrong-message-does-not-compile.md): 23 mistakes nobody can make.
8. [A failure says whether to ask again](architecture/a-failure-says-whether-to-ask-again.md): the page stops guessing.
9. [The page names a folder, not a file](architecture/the-page-names-a-folder-and-not-a-file.md): permission is the only way in.

**One owner for each fact:**

10. [The programs are listed once](architecture/the-programs-of-a-computer-are-listed-once.md): "refused" is not "nobody".
11. [What the computer spends is read once](architecture/what-the-computer-spends-is-read-once.md): four faults, one cause.

**Files a newer version wrote:**

12. [A newer file is left alone](architecture/a-newer-file-is-left-alone.md): a failed read is not an absent file.
13. [A log says what it cannot show](architecture/a-log-says-what-it-cannot-show.md): a short list that admits it.
14. [A request and its end are two lines](architecture/a-request-and-its-end-are-two-lines.md): nothing written is changed.
15. [A folder off the list stays off](architecture/a-folder-off-the-list-stays-off.md): what only the running app showed.
16. [A removal says what goes with it](architecture/a-removal-says-what-goes-with-it.md): the guess that was wrong three ways.

**The knot:**

17. [A plan is read against the code](ways-of-working/a-plan-is-read-against-the-code.md): it stood in our own list all along.
18. [No module reaches itself](architecture/no-module-of-the-app-reaches-itself.md): how it was untied.
19. [Git is asked in one place](architecture/the-app-asks-git-in-one-place.md): a clean-up that found an old fault.
20. [A text leaves only with its line](architecture/a-text-leaves-only-with-its-line-in-the-log.md): a promise that had rested on habit.
21. [A read starts from its permission](architecture/a-read-of-a-folder-starts-from-its-permission.md): finished, and then four more finds.

**What the trial changed:**

22. [The plan was tried, and lost](ways-of-working/the-plan-was-tried-and-lost.md): it catches more and costs more.
23. [A failure without a sentence is refused](architecture/a-failure-without-a-sentence-is-refused.md): the silence it found.
24. [An operation is one shared line](architecture/an-operation-is-registered-by-one-line.md): two branches stop colliding.
25. [A test cannot answer what Rust never says](architecture/a-test-cannot-answer-what-rust-never-says.md): stand-ins that proved nothing.
26. [The run history is read in Rust](architecture/the-run-history-is-read-in-rust.md): the first use of that line, and what did not fit.
27. [Half an emoji costs no record](architecture/half-an-emoji-costs-no-record.md): what the move would have broken.
28. [One more file is a few lines](architecture/one-more-file-read-is-a-few-lines.md): the copies of the first three, ended.
29. [A small feature is one folder and one line](architecture/a-small-feature-is-one-folder-and-one-line.md): made to be taken out.
30. [It leaves with its Rust side](architecture/a-small-feature-leaves-with-its-rust-side.md): taken out once, to see.
31. [A step is weighed again](ways-of-working/a-step-is-weighed-again-before-it-is-built.md): one dropped, one refused in part.
32. [A worktree is read when something changed](app-speed/a-worktree-is-read-when-something-in-it-changed.md): what was built in its place.
33. [A change is written down first](architecture/a-change-is-written-down-before-it-is-made.md): a door, and its first use.
34. [Only a change with no way back needs it](architecture/only-a-change-with-no-way-back-needs-the-door.md): counted before 130 commands moved.
35. [A commit does not wait for the network](architecture/a-commit-does-not-wait-for-the-network.md): one connection in place of two.
36. [Two texts can come back](architecture/a-deleted-project-and-a-restored-file-come-back.md): what helps more than a line in a log.
37. [Cleanup keeps what it cannot see](reliability/a-cleanup-keeps-work-it-cannot-see.md): the repairs made four new faults.
38. [Deleting a fix says what is lost](architecture/deleting-a-fix-says-what-is-lost.md): it had said "removed" without looking.
39. [The connected tools have one reader](architecture/the-connected-tools-are-read-and-changed-in-one-place.md): three rounds of rules, and one sentence in their place.
40. [A read that failed ends no agent](architecture/a-read-that-failed-ends-no-agent.md): two facts in place of two crates.

**Towards the conversation in Rust:**

41. [The agent's lines have types](architecture/the-agents-lines-have-types-in-rust.md): a library refused, and recordings with a gap. No longer in use.
42. [A turn goes on when its screen is left](architecture/a-turn-goes-on-when-its-screen-is-left.md): the smallest step first.
43. [We try the real agent first](ways-of-working/a-real-agent-shows-what-a-stand-in-hides.md): what our polite stand-in hid.

**On the way:**

44. [A test makes Git do what it counts on](checks/a-test-makes-git-do-what-it-counts-on.md): a newer Git stopped every merge with Rust in it.
45. [The commit hook works on a Mac](checks/the-commit-hook-reads-message-files-on-a-mac.md): a check that had never refused.
46. [A started check never passes unread](reliability/a-script-knows-it-was-started.md): it was not one script but 162.
47. [A CI job does not hold the machine it waits for](checks/a-job-never-holds-the-runner-it-waits-for.md): waiting jobs kept the builder out.
48. [Joined parts are checked again](ways-of-working/finished-parts-are-checked-again-once-joined.md): what no part could show alone.
49. [The tests make half the file changes](checks/the-app-s-tests-make-half-the-file-changes.md): a target that was not reached.
50. [Tests take their folders away](checks/tests-take-their-temporary-folders-away.md): 20,154 that nobody had seen.

**Agent writes and scheduled runs:**

51. [One rule says which requests wait](architecture/one-rule-says-which-writes-wait.md): recorded as data first, then compared at random.
52. [A scheduled run is paid for once](reliability/a-round-is-paid-for-once.md): one write in the right order, not two new crates.

**The conversation in Rust**, off by default:

53. [A conversation can live in the app](architecture/a-conversation-with-an-agent-can-live-in-the-app.md): what a reload no longer ends. No longer in use.
54. [A stop passes everything that waits](architecture/a-stop-passes-everything-that-waits.md): 12 faults, and then 6. No longer in use.
55. [An Allow is spent once](architecture/an-allow-is-spent-once.md): a "yes" that knows what it was for. No longer in use.
56. [Done means the agent has it](architecture/done-means-the-agent-has-its-line.md): what the crash test found. No longer in use.
57. [An agent program is one file of facts](architecture/an-agent-program-is-one-file-of-recorded-facts.md): Codex, tried in 31 cases.
58. [A new path stands beside the old](architecture/one-path-replaces-another-behind-a-switch.md): one switch for each program. No longer in use.

**The app crate is cut:**

59. [The first crate left](architecture/what-asks-a-model-stands-outside-the-app-crate.md): the one that saves least, and a trap in the tests.
60. [An open folder is read outside it](architecture/an-open-folder-is-read-outside-the-app-crate.md): the same trap again, and what only Windows showed.
61. [Git is run outside it](architecture/git-is-run-outside-the-app-crate.md): a small gain, and a comparison that had not looked.
62. [All the areas stand outside it](architecture/the-areas-of-the-app-stand-in-crates-of-their-own.md): quick inside an area, dearer from nothing.

The next slice adds its part in its own pull request, once it is built and reviewed:

- If it finishes something a file above tells, it updates that file, its figures and its last heading.
  If it is something new, it gets a file in `architecture/`, named by what is now true, and one line here.
- The file says what went wrong on the way and what the review found, with the commit.
- A figure is written down on the day it is measured, with its source. Notes outside the repository go.
- A slice that only prepares another waits for that one. What is planned is not told as done.
