---
title: Where a problem should have been stopped
doc_type: idea
status: current
area: harness
date: 2026-12-19
description: "Harness finds the fixes where only that one case is now tested, shows the earliest place the next one could be stopped, and later counts whether it was."
---

# Where a problem should have been stopped

**In one minute.** Agents repair what people report, and each repair brings a test for that one case.
Then the same sort of problem returns somewhere else. On our own repository we read 95 problems that
had reached the main branch: for 80 of them nothing would stop the next one like it, and 63 of those
have only the test that came with their own fix.

Harness can show that gap. It reads the fixes in the repository's own Git history, lets the person's
agent sort them into kinds, and draws each kind on the path Harness › Checks already shows (Edit,
Commit, Push, Pull request, After merge): where it got through, and the earliest place it could have
been stopped. The person asks their agent for that one check. Later Atlas counts, from Git, whether
the kind came back.

**Recommended:** Atlas finds and counts with Git alone, the agent sorts and explains, and the person
decides one check at a time. The results are plain Markdown documents in the person's folder.

**The strongest argument against it:** a check stops fewer problems than one hopes. On problems kept
aside for testing, our best five rules were judged to stop about 11 of 32, and that figure is
optimistic. A person can also paste one paragraph into their agent today and get most of the list. The
idea must beat that paragraph before anyone builds a screen.

**Words.**

- A *fix* is a commit whose title says it repairs something.
- It *got through* when the lines it repairs reached the main branch in an earlier merge. A repair
  made inside the same merge never reached anyone.
- A *kind* is a group of fixes that went wrong for the same reason.
- An *area* is a part of the product as the person's map names it.
- A *check* is anything automatic that can say no: a type rule, a lint rule, a test, a Git hook, a CI
  job. It covers *one case* when only the same mistake in the same place would fail it.

## Person and moment

1. **Someone who builds with agents and does not read code.** They ask for a repair of something they
   believe was repaired last week. They cannot tell whether it is the same problem, a new one that
   looks alike, or a repair that was lost. They merge and hope.
2. **A developer who hands changes to Claude Code or Codex** (the person of decision 1c8b10e1). They
   merge more than they read. Every fix came with a test and looked finished, and a similar fix is
   back a week later.

**What was observed.** The owner asked for this on 2026-12-19, after we began doing it by hand on this
repository. No one else has been watched, and the first person above is an assumption.

**What they want to know, in their words:**

1. What keeps breaking in my product?
2. It was fixed. Does anything stop the next one?
3. What is the smallest thing that would?
4. Did it stop?

**What they do today.** They tell the agent "never do that again", which becomes a line in an
instruction file that may or may not be followed. They accept the one test that came with the fix. Or
they paste a prompt that makes an agent read the Git log. Each ends in a conversation, and nothing
later says whether it worked.

## Proof on our own repository

Done by hand on 2026-12-19 by one agent that read commits and pull requests. It drew 230 fix commits,
spread over weeks and areas, from the 1,766 product fixes since 2026-11-04. One reader decided every
label, and nobody has checked them a second time.

**From a title to a real problem**

| Step | Left |
|---|---|
| Commits titled fix, drawn | 230 |
| The lines they repair came in with the same merge, so nobody met the problem | −98 |
| No earlier line to trace | −10 |
| Set aside by reading: not a problem anyone could meet | −27 |
| **Real problems that got through** | **95** |

- **A title alone is right 4 times in 10** (95 of 230). Asking Git whether the repaired lines came from
  an earlier merge raises that to 8 in 10 (95 of 122). The rest needs a reader.
- **Reading merged changes only is not enough either.** 34 of the 95 fixes sat inside a merge titled as
  something else, mostly a new feature.
- **People met them.** 74 of the 95 were in a published release. They lived 17 days at the median, and
  39 for the released ones.

**Does anything stop the next one?**

| | Of 95 |
|---|---|
| Only the one case is tested | 63 |
| Nothing at all | 17 |
| A general check exists, but it came later, ran too late or was too narrow | 15 |

This is the finding to build on. A count of "fixes without a test" would have said that all is well:
of 284 merged fixes to product files in 60 days, 253 (89%) also changed a test.

**What kinds there were, and what could stop them**

| Kind | Count | Cheapest check that could stop it, as judged |
|---|---|---|
| Layout that does not fit | 15 | browser test 5, simulated sizes 5, a person 3 |
| Words that are not true | 11 | a person 8 |
| Different on another system | 10 | lint or type rule 4, small test 3 |
| Out-of-date state on screen | 9 | small test 3, others spread |
| Wording that is unclear | 9 | a person 6 |
| Two copies of one rule that drift apart | 8 | a test that compares them 5, one copy instead of two 2 |
| Motion | 7 | browser test 5, simulation 2 |
| Seven more, 3 to 5 each | 26 | mixed |

- **A lint or type rule was the cheapest answer for 7 of the 95.** A tool that only writes lint rules
  would miss the other 88.
- **For 25 the only answer was a question a person or agent must ask.** We tried such questions:
  fifteen of them, written from two thirds of the problems. On the last third about 20 of 32 hits were
  noise and 6 fitted. Five rules about design or simulated input did better, with about 11 of 32 judged
  stopped. The reader had seen that last third, so even 11 is optimistic.
- **Some were caught by a check we had, too late.** Running it earlier costs less than writing a new
  one.
- **Kinds cross areas.** The 15 layout problems sit in six areas. Only seven pairs of kind and area
  have three or more. So the kind is the row, and the area is a fact about it.
- **The cost** was about 12 minutes and 155,000 tokens for the 230.

An earlier count agrees (`pnpm who-catches-what`, rule in `scripts/records/who-catches-what-rule.md`,
results in `docs/specs/2026-11-27-when-people-cannot-keep-up.md`, round 7). 50 of 52 merged fixes
corrected lines an earlier change wrote. A rule that named *which* change was wrong in 6 of 20, and a
rule that named *what caught it* was wrong in 8 of 20. By hand, a check had caught 11 of the 20, and
nobody could say for 5. The problems no check caught were mostly the app saying something untrue.

**What this killed in the first draft of this idea**

1. *A list made from commit titles, offered as the result.* It is wrong more often than right.
2. *Reading only the merged changes.* It misses a third.
3. *"This fix has no test" as the headline.* Nearly every fix has one, and it guards one case.
4. *A generated list of review questions.* Mostly noise.
5. *"One check stops one kind".* A check stops a share of a kind. The screen gives that share.
6. *Grouping by area, or colouring the map.* Too few repeat in one area, and only 9 of the 95 touched a
   file our map names.

**Still open**

- [ ] Give one pasted paragraph the same history and compare the two answers without names.
- [ ] Write one check for each of the three largest kinds that a check can stop, and run each on the
      code before its fixes. `pnpm tests:fail-first` does this for a fix made today.
- [ ] Let a second reader label 20 of the 95.
- [ ] Do it on one repository that is not ours, with fewer tests and other titles.

## Other projects mark fixes differently

Counted the same day over one year of merged changes (Vitest, Django, ripgrep, Flask).

| Repository | Changes | Titles that say fix | Note |
|---|---|---|---|
| Vitest | 1,299 | 600 | Uses types such as `fix:` |
| Django | 1,064 | 606 | "Fixed #17631 -- ..." closes any ticket. Among 15 titles picked evenly are "Dropped support for GDAL 3.3 and 3.4" and "Added sprints quickstart docs page". |
| ripgrep | 175 | 39 | Plain sentences |
| Flask | 46 | 11 | Too few for kinds |

So where titles have no types, the list must say that it found words and not problems.

## What others have done

Read on 2026-12-19. Nothing is copied from any of them.

| Who | What works | Where it stops | What we take |
|---|---|---|---|
| A bug prediction tool at Google ([Lewis et al., ICSE 2013](https://research.google/pubs/does-bug-prediction-support-human-developers-findings-from-a-google-case-study/); abstract, and a [review](https://neverworkintheory.org/2013/06/06/does-bug-prediction-support-human-developers-findings-from-a-google-case-study.html)) | It marked the files with the most past fixes | Developers behaved the same. The review says the marks gave them nothing to do. | Never show a list of trouble without the next step |
| Tracing a fix to the change that caused it, called SZZ ([Rosa et al., ICSE 2021](https://arxiv.org/abs/2102.03300)) | Finds a suspect change by itself | In their main table the most precise of nine versions was right 73% of the time and found 57% | Use the trace only to ask "same merge or an earlier one?". Never name a cause or a culprit. |
| Sorting problems by what exposed them ([Chillarege et al., 1992](https://chillarege.com/docs/Papers/concept); abstract only) | Shows which stage of work lets problems through | People must fill in a form for each problem | The question "which stage should have seen this?", with the form filled by an agent |
| How reliable a bug label is ([Herzig et al., ICSE 2013](https://www.microsoft.com/en-us/research/publication/its-not-a-bug-its-a-feature-how-misclassification-impacts-bug-prediction/); summary) | 33.8% of over 7,000 bug reports were not bugs | It is about reports, not commits | Always let "not a problem" be an answer |
| Outcomes as a test for review ([Hegazy, Anthropic, 8 Dec 2026](https://claude.dev/blog/our-prs-doubled-every-45-days/)) | A year of incidents, reverts and follow-up fixes measures whether automatic review finds real problems | It tunes one company's review; a reader gets no tool | Merged outcomes are better evidence than opinions in comments |
| A tool written wholly by an agent ([Leith, 24 Sep 2026](https://arxiv.org/abs/2609.29744), CC BY 4.0; abstract) | 14.3% of code-writing steps held a real error that the agent's own tests caught later | One 21,000-line project; it counts what was caught, not what got through | Agents do test themselves. The gap is what those tests do not cover. |
| Taskless, and shared prompts that read the Git log ([briefing, 23 Nov 2026](https://mindpattern.ai/s/2026-11-23-developers-are-mining-git-history-to-turn-repeat-agent-mistakes-into-lint-rules); licence not found) | Turns review comments and repeated fixes into lint rules, each with an example that must fail | Lint rules only: 7 of our 95. Nothing says later whether the kind stopped. | A check counts only when it fails on the old code |
| jev-lint ([repository](https://github.com/ckorhonen/jev-lint), MIT) | A model answers yes or no per rule after each edit; a later comparison shows whether a rule helped | Learns from its own findings, not from what was merged and repaired | Compare before and after |
| Repowise ([repository](https://github.com/repowise-dev/repowise), AGPL-3.0) | Traces fix commits to files and warns an agent that edits a file with many | By file, not by kind or by which check was missing | Nothing; we read its page, not its code |
| A six-week study of rules for agents ([Hassanzadeh Aliabadi, Oct 2026](https://arxiv.org/abs/2610.32578); abstract) | Replayed past failures with and without their rule: in three of four finished tasks the failure did not return either way | One person, one repository | A check can outlive its reason, so it needs an end as well as a start |

**What is new here.** Finding repeated fixes with an agent is not new. These four together are, as far
as this search found:

1. **"Fixed, but only this case."** Others say where bugs were. This says which repairs stop nothing
   but their own repeat.
2. **The place on the path.** Where it got through, and the earliest stage that could stop it. Harness
   already reads the path from the repository's files, so "you have this check, but it runs too late"
   comes from evidence.
3. **Two separate witnesses.** Git, read by Atlas, does the counting. The agent does the explaining.
   Every fix an agent names must be one Atlas found, and the screen says which words are whose.
4. **An ending.** The kind is counted again after the check arrives, with an honest "too early to
   say", and a check that no longer earns its time can be taken out.

## Ways to do it

| Way | Gives | Costs | Verdict |
|---|---|---|---|
| **A. Nothing new.** Offer the prompt to copy | Most of the list, today, in any agent | Nothing stays. The agent that made the mistakes judges them. No second look. | The one to beat. If it ties, ship it and stop. |
| **B. Git only.** A screen that lists the fixes that got through | Offline, seconds, sends nothing | About 2 in 10 rows are wrong, and it cannot say why anything broke or whether a test covers more than one case | Too little alone; it is the ground under D |
| **C. Ask at every fix.** When an agent repairs something, it also answers "where else can this happen, and what would stop the next one?" and writes it into the commit message | Cheapest of all: the agent still has the whole problem in mind. No reading of the past. | Empty on the first day, only as good as the habit, and unmeasured | The second thing to build |
| **D. Git finds, the agent sorts, one check at a time, then a count again** | Answers all four questions, from the first day | One agent turn of minutes, and a new kind of document | **Recommended** |
| **E. Colour the map by fixes** | Very easy to look at | 9 of 95 land on the map. An uncoloured area would read as healthy. | No |

**The smallest one that needs no model is B.** It can say how many commits call themselves a fix, how
many repair lines that an earlier merge brought in, when, in which files, and whether a test file
changed too. It cannot say that a fix was a real problem, that two fixes share a reason, or that a
test covers more than its own case.

## What Git knows and what the agent must say

| Fact on screen | Who says it | How sure |
|---|---|---|
| This commit is on main, on this date, with this title and these files | Git | Certain |
| It repaired lines from an earlier merge | Git, by tracing those lines | Right about the lines. A move or a reformat can make old lines look new. |
| It was a real problem | The agent, after reading | 27 of 122 were removed here at this step |
| These fixes are one kind, and why it happened | The agent | A claim; the fixes are listed so it can be checked |
| Only this case is tested | The agent, after reading the tests | A claim, and the one that matters most |
| Which part of the map it belongs to | The agent, choosing among the map's own names | A claim; a name not on the map is refused |
| Which stage runs a given check | The repository's files, as Harness › Checks reads them | As sure as that screen, including its "Can't tell" |
| The new check would have stopped 4 of 7 | The agent that ran it on the old code | A claim, shown as "reported by" |
| Fixes of this kind since the check | Git finds new fixes; the agent or the person says whether they are this kind | Certain, then a claim |

## The flow

1. When the person opens Harness › Checks, the path ends with one more stage, **Fixed later**. Nothing
   was sent and no model ran. Before sorting, the stage shows no number, because the raw number is
   wrong too often.
2. When they select it, they see in one sentence how many fixes seem to have got through, the newest
   ten by title, and **Ask an agent to sort these**.
3. When they press it, Atlas fills the conversation beside the map with the request and the list, and
   shows what the agent will read and write. Nothing leaves until they press send.
4. The agent reads titles and messages first and opens the changes it needs. For each kind with two or
   more fixes it writes one document. Atlas checks every fix it names against the list Git gave, and
   leaves out and counts any that is not there.
5. Each kind appears as a row as soon as its document is written. Kinds where only single cases are
   tested come first, the most repeated at the top.
6. When the person selects a kind, the path marks two places: where it got through and the earliest
   stage that could stop it. Beside it: what went wrong, why nothing stopped it, the smallest check,
   and the fixes.
7. When they press **Copy request for this check**, the request goes to the clipboard, for an agent
   working in the repository. It asks for one check at the named stage, run on the code before each
   fix of the kind, with the number it would have stopped and the seconds it adds. It goes through
   their usual review and merge.
8. When that change is merged and the document names it, the row reads **Check added** and the count
   starts again.
9. **The agent is wrong.** The person presses **Not the same problem** on a fix, or **Not a problem**,
   and the count follows.
10. **The evidence is missing.** With no request sent, or none possible, the list from step 2 stays. It
    never says "nothing is wrong".

**The order the agent must try**, cheapest first, stopping at the first that works:

1. Run a check that exists earlier on the path.
2. Widen a check that exists, from one case to the kind.
3. Make the mistake impossible: one copy instead of two, a type, an interface that cannot be misused.
4. A lint rule.
5. A fast test before push, including one that tries many sizes or orders.
6. A browser test or a full test in CI.

"No check can know this, a person has to look" is a full answer, and it was right for a quarter of
ours. The agent is never asked to invent review questions.

## The main screen

```text
 Harness    Improve   Context   Guardrails   [Checks]   Conflicts
 -------------------------------------------------------------------------------------------
  Edit ------ Commit ------ Push ---- : ---- Pull request ---- After merge ---- Fixed later
  4 hooks     2 hooks       5 commands:      21 jobs           3 workflows      6 kinds
                            (o) could stop it here                      (x) got through here
 -------------------------------------------------------------------------------------------
  What keeps coming back                         | Buttons that do not fit a narrow window
  95 problems, back to 4 Nov · 12 not sorted     | 7 fixes in Library, Map · last 14 Dec
                                                 |
  Fixed, but nothing stops the next one          | What went wrong
  > Buttons that do not fit          7 fixes     |   ...
    Counts differ on two screens     5 fixes     | Why nothing stopped it
  Stopped earlier now                            |   Each fix brought a test for its own button.
    Text missing in one language     4 fixes     | The smallest check that could
      Check added · not seen in 120 changes      |   ...   Runs at: Push
  A person has to look                           | The 7 fixes                       [Show]
    Wording that was not true        4 fixes     |
                                                 | Sorted by Claude Code. Counts are from Git.
  [Ask an agent to sort 12 new fixes]            | [Copy request for this check]
```

The rows are invented. Someone new reads the three headings on the left and one button. A developer
opens the fixes, the files, the stage and the old code.

**Why Checks and not another place.** Checks already answers "what looks at a change, and when". What
got past all of it is the natural end of that line. Improve was the other candidate, but its three
places hold notes about the person's own habits with their agent. A sixth tab would need its own
reason to be opened. No route is added. The Tools stage in `docs/specs/2026-12-17-dev-environment.md`
would add a stage at the other end; seven stages in a 1040-pixel window must be drawn before either is
built.

## States

The website shows Harness's app-only page in every state. In the macOS app:

| State | What the person sees and can do |
|---|---|
| No repository connected, or not allowed to read it | Harness's existing stage that connects one |
| The folder is not in a Git repository | `notGit`; the other Checks stages stay |
| Reading history | Existing wait rule: nothing for 400 ms, then `reading` with {done} of {total} |
| Nothing found | `none.title`, `none.body`, with how many commits were read |
| Titles do not mark fixes (under half have a type such as `fix:`) | `words.note`: found by words, so more of them are not problems |
| Only part of the history is on this computer | `shallow`, with the command to copy; lines older than that cannot be traced and their fixes are left out and counted |
| Very long history | The newest 2,000 commits, and of those the newest 100 fixes; `limit` says how far back that is |
| Found, not sorted | `lead.found`, ten titles, **Ask an agent to sort these** |
| No agent connected | The same; the button opens Agents |
| Sorting | Rows arrive one by one, `sorting` counts them; the person may leave |
| Stopped, or the agent failed | `stopped`; documents already written stay, Undo removes them |
| Sorted | Rows, the two marks on the path, the detail |
| New fixes since | `unsorted`, and the button names the number |
| A document names a fix Git does not have | `notInHistory` on that row; the fix is not counted |
| A document was edited by hand | Shown as written; counts still come from Git |
| A document cannot be read | `unreadable` with its path; the other rows stay |
| Reading history failed | `failed.title`, `failed.body`, **Try again**; the last result stays with its time |
| Largest | 100 fixes a request, 40 kinds drawn, then Show all |

## Words on screen

English only here. The Korean draft is kept for the spec, because documents in this repository are in
English.

| Key | Where | English |
|---|---|---|
| `stage` | Path | Fixed later |
| `count.kinds` | Path, once sorted | {n} kinds |
| `when` | Stage heading | Problems that were merged and fixed afterwards. |
| `title` | List heading | What keeps coming back |
| `lead.found` | Not sorted | {n} fixes seem to repair something merged earlier. Atlas compared them with your Git history on this computer. Some may not be real problems. |
| `lead.sorted` | Sorted | {n} problems, back to {date} |
| `unsorted` | Sorted | {n} not sorted yet |
| `sort` / `sortNew` | Button | Ask an agent to sort these / Ask an agent to sort {n} new fixes |
| `sortReach` | Under the button | The agent reads these fixes and their code and sends what it reads to its provider. It writes one document per kind in {folder} and changes no code. |
| `sortCost` | Under it, once known | The last time took {minutes} min and {tokens} tokens. |
| `reading` / `sorting` | Status | Reading fixes, {done} of {total} / {done} of {total} fixes sorted. You can leave this screen. |
| `stopped` | Status | Sorting stopped. {n} kinds are written and kept. |
| `group.open` / `group.added` / `group.person` | Row headings | Fixed, but nothing stops the next one / Stopped earlier now / A person has to look |
| `status.oneCase` / `status.none` / `status.late` | Row | Only the cases that happened are tested / Nothing tests this / A check runs too late |
| `status.added` / `status.back` | Row | Check added / Came back |
| `mark.through` / `mark.could` | Path | Got through here / Could stop it here |
| `detail.what` / `.why` / `.check` / `.stage` / `.fixes` | Detail | What went wrong / Why nothing stopped it / The smallest check that could / Runs at / The fixes |
| `source` | Detail foot | Sorted by {agent}. Counts are from Git. |
| `copy` / `copied` | Button | Copy request for this check / Copied. Paste it to an agent working in {repository}. |
| `proofReported` | After a check | {agent} reports that this check would have stopped {n} of these {total} fixes and adds {seconds} s. |
| `notSame` / `notProblem` | Fix row | Not the same problem / Not a problem |
| `seen.none` | After a check | Not seen in the {n} changes since {date} |
| `seen.early` | With it | Too early to say. It used to come back about once in {n} changes. |
| `seen.quiet` | Instead of it | At the old rate it would have come back about three times by now. |
| `seen.maybe` | After a check | {n} new fixes touch the same files. They are not sorted yet. |
| `none.title` / `none.body` | Empty | No fixes found / Atlas read {n} commits and looked for titles that say fix, bug or revert. That does not mean nothing broke. |
| `words.note` | Notice | Titles here do not mark fixes, so Atlas looks for words like fix and bug. More of these may not be problems. |
| `shallow` | Notice | Only {n} commits are on this computer. Run {command} to get the rest. |
| `limit` | Notice | The newest {n} commits, back to {date} |
| `notInHistory` | Row | {n} fixes named here are not in this history and are not counted. |
| `notGit` | Stage | This folder is not in a Git repository, so there is no history to read. |
| `unreadable` | Row | Atlas could not read {file}. Open it to repair it. |
| `failed.title` / `failed.body` | Failure | Could not read the history / Git did not answer for {repository}. Nothing was changed. |

## When a kind counts as stopped

A problem that came back five times in 900 changes comes back about once in 180. Seeing none in the
next 100 says little. So the rule counts merged changes, not days, because the pace of work varies:

- Expected returns = (fixes of this kind before the check ÷ changes read before it) × changes since.
- Under three expected: "Too early to say". At three or more with none seen: the `seen.quiet`
  sentence. If nothing had changed, none would be seen about one time in twenty.
- One return at any time: "Came back", at once, with the fix it came back in. A check that stops a
  share of a kind will read so, and that is true.

With the pace of this repository (949 merged changes in 60 days), a kind that came back five times
needs about 570 changes, or 36 days. A project with 50 changes a year will almost always read "Too
early to say", and that is true too. The worst kinds were chosen because they were bad, so some would
have calmed down anyway. The screen therefore says "not seen", never "this check fixed it".

## What is read, kept and sent

| | |
|---|---|
| Read by Atlas | From the connected repository's committed history on this computer: hash, parents, time, title and changed file names of the newest 2,000 commits, and for the fixes which earlier commit last wrote the repaired lines. No author name or e-mail, no file text shown or kept, no fetch. |
| Read by the agent | Messages and code of the fixes in the request, with its own tools and permissions |
| Kept | One Markdown document per kind in the person's ontology folder, under `repeated-fixes/`, without a `kind:` so it never becomes a point on the map; plus one summary with the last commit read and the fixes set aside. Nothing in the app's own data. The counts are worked out again each time. |
| Sent | Nothing by Atlas alone. After the person presses send, the request (hashes, titles, map names) and what the agent reads go to that agent's provider, as any conversation does. Text from the repository is marked as quoted data. |
| Written in the repository's code | Nothing by Atlas. A check is written by an agent outside Atlas, in a change the person merges. |

**Why documents and not a private store.** The person can read, correct and delete them, Git keeps
their history, a teammate gets them, and the next agent that searches the folder finds "this broke
five times for this reason" before it starts.

**Which exception it needs.** Changes already reads commit titles and file names of the same repository
through the same permission. Tracing lines is new, and Harness's written exception
(`.claude/rules/surface-exceptions.md`, "Reading a connected repository's harness files") lists
neither, so it needs one decision record and one new section there. The document's shape is a public
file format, so it also needs a decision and a page in `docs/contracts/`.

## Where the work runs

- The read, the trace, the title rules and the expected-returns arithmetic go in Rust, on the Git
  runner that already refuses a repository's own programs. The page draws.
- It runs when Fixed later is selected, one Git process at a time, off the main thread, and only for
  commits not traced yet while the app is open. Measured here on 2026-12-19, one run each, 18-core Mac
  with other work running: 0.2 s to list 2,000 commits, 12 s to trace 95 fixes (66 ms at the median,
  1.9 s for the worst). So the list draws first and the trace fills in; a fix slower than 5 s is left
  out and counted.
- The agent's part took 12 minutes and 155,000 tokens for 230 fixes. A request holds 100 at most. The
  button's line shows the last request's own figures from that computer, and nothing before there are
  any.
- A scheduled run starts only when memory is normal and the computer is under half busy, the rule
  Improve's background check uses.

## From one press to automatic

| What | First | Can become automatic | What still asks |
|---|---|---|---|
| Finding fixes | On opening the stage | It already is: it sends nothing | Nothing |
| Sorting new fixes | A press and a send | A weekly run in Automations, allowed once for this computer and folder, capped at 100 fixes, writing only under `repeated-fixes/` | The first permission, which names the agent and the weekly limit |
| Writing the check | Copy and paste | Once Atlas can start an agent in its own worktree: prepare each check on its own branch, one at a time | Merging it |
| Counting again | Automatic | — | Nothing |
| Taking a check out | A press | Never by itself | Always |

So "one click" is one permission: from then on new fixes are sorted every week and the next check
waits on a branch. Merging stays with the person, because a new check can stop their work. Each check
also costs time at every push. Here all local check runs took 965 minutes in one day across parallel
worktrees (`docs/specs/2026-12-19-fast-verification.md`), so the request asks for the added seconds and
the detail shows them.

## How it is built, and what each slice proves

| Slice | What a person gets | What it proves, or we stop |
|---|---|---|
| 0. By hand, half done | Nothing on screen | The kinds are real (done). Checks written for the three largest would have stopped a useful share, and the result beats a pasted prompt (open). |
| 1. The stage and the kinds | Fixed later on the path, the trace, the request, the rows, the two marks, corrections | An agent's sorting can be checked, and a person who does not read code can say what nothing stops |
| 2. One check | The request to copy, and "Check added" read from the files | Checks really get added, and they fail on the old code |
| 3. Ask at the fix | One line offered for the agent's instructions, and the answers read from commit messages | Catching it while the agent still knows the problem is cheaper than reading the past |
| 4. Did it stop | The count after the check | The whole reason for the feature |
| 5. By itself | The weekly run; later the branch | People leave it on |

The Git-only list does not ship alone. It is wrong 2 times in 10 and gives nothing to do, which is the
list that changed nothing at Google.

## Acceptance criteria for slice 1

1. **The moment.** Given this repository in the installed app, when someone who has not seen the
   screen opens Fixed later, then within 30 seconds they say one thing that was fixed but can happen
   again, and where it could be stopped. Recorded walk, a developer and a person who does not read
   code. *Fails if* either names a file instead of a problem, or reads the count as a score.
2. **The list is at least as good as ours.** Given the 230 drawn fixes, the trace keeps at least 90 of
   the 95 real ones and no more than 30 others (Rust test over the recorded list). *Fails if* a repair
   inside its own merge is listed.
3. **Other histories.** Given fixture histories in five title styles (types, ticket numbers, plain
   sentences, Korean, squashed merges), the fixes equal a hand-made table (Rust test over a shared case
   file).
4. **An agent cannot invent a fix.** Given a document that names one real fix, one unknown hash and one
   commit that is no fix, the row counts one and says that two are left out (Rust test).
5. **Nothing leaves without a press.** Opening, selecting and reloading start no request and run no
   program but Git, and the request only fills the input box (browser test with network and process
   counts).
6. **Every state has a next step.** Not Git, partial history, no fixes, no agent, stopped, unreadable
   document and failed read each show their own words and one action (browser test, one picture each in
   both languages).
7. **It stays out of the way.** On 2,000 commits the list draws within 1 s and the window drops no
   frame while the trace runs (performance test on the minimum macOS version).
8. **Recovery.** Given a sorting stopped halfway, the written kinds stay, Undo removes exactly them, and
   the next request begins with the fixes that are left (browser test).

## How we measure that it helps

On this repository first, from Git and the kept documents, never from other people's computers:

- **Return.** For kinds that got a check, returns seen against returns expected. Kinds that got none
  are the comparison: if both fall alike, the checks did nothing.
- **One case only.** 63 of 95 today. After two months, the same count on new problems should be lower.
- **Cost.** Seconds added to a push by these checks, and tokens spent on sorting.
- **Use.** Whether the owner comes back within 30 days without being reminded.

## Reasons to drop it

Written the same day as the result above, so they were not sealed before it. The first was set at 80
in an earlier draft and is missed by two.

1. After tracing, fewer than 80 in 100 listed fixes are real problems. **Here: 78.** So the list is
   never shown as a result before sorting. Under 60 on a second repository, we stop.
2. Checks written for the three largest kinds that a check can stop would have stopped fewer than a
   third of their fixes.
3. Shown side by side without names, the owner does not prefer this result to the answer of one pasted
   paragraph. Then we ship the paragraph as a skill and no screen.
4. After slice 2, no kind that got a check does better than the kinds that got none.
5. The checks add more time in a week than the problems they stop would have cost.

## Questions only the owner can answer

1. May these documents live in the ontology folder and so be committed, where a teammate also reads
   what kept breaking? I assumed yes. The other way is the app's private data, which no agent or
   teammate sees.
2. When it runs by itself, may an agent also prepare the missing check on a branch without a press? I
   assumed not before Atlas can start agents in worktrees, and then only after one permission.
