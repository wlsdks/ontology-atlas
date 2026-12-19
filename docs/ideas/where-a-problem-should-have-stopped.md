---
title: Where a problem should have been stopped
doc_type: idea
status: superseded
superseded_by: docs/specs/2026-12-19-fixed-later.md
area: harness
date: 2026-12-19
description: "Chosen on 2026-12-19: Harness shows which kinds of problem got past the checks. Suggesting a check for a kind was dropped after a measurement."
---

# Where a problem should have been stopped

**Chosen on 2026-12-19.** What to build is in
[the spec](../specs/2026-12-19-fixed-later.md). This page keeps the evidence behind it.

**In one minute.** Agents repair what people report, and each repair brings a test for that one case.
Then the same sort of problem returns somewhere else. On our own repository we read 95 problems that
had reached the main branch: for 80 of them nothing would stop the next one like it, and 63 of those
have only the test that came with their own fix.

Harness can show that gap, on the path its Checks tab already draws from Edit to After merge, with the
earliest place each kind could be stopped.

**What the test of this idea changed.** The idea's own rule said: if one pasted paragraph does as well,
do not build a search. On 2026-12-19 one did. An agent that had seen none of this work found 395 fixes
in eleven groups in about 12 minutes, each with its smallest check and the commits. So Atlas does not
find, trace or sort fixes itself. It sends the request, shows the pages and asks Git whether each commit
is real.

**What the second test took away.** The idea said that one small check stops the next problem of its kind.
On 2026-12-19 an agent that knew this repository built three such checks, one per kind, and they stopped 5
of 28 past defects and none of the 9 kept aside. So Atlas suggests no check, and no "earliest place". But
on their first runs the same checks turned up five faults in today's code that nobody had reported.
The spec's next slice therefore looks for a kind everywhere in today's code. Its trial passed the same day:
24 of 24 finds were real.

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

- [x] Give one pasted paragraph the same history and compare the answers. Done on 2026-12-19; see above.
- [x] Write one check for each of three kinds and try each on past defects. Done on 2026-12-19: two answers
      for one fact 1 of 7, old content staying on screen 1 of 8, names and panels that do not fit 3 of 13.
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
3. **Two separate witnesses.** The agent finds, sorts and explains. Git, asked by Atlas, contradicts it
   where a named commit is not real.
4. **An ending.** The kind is counted again after the check arrives, with an honest "too early to
   say", and a check that no longer earns its time can be taken out.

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

## How we measure that it helps

On this repository first, from Git and the kept documents, never from other people's computers:

- **Return.** For kinds that got a check, returns seen against returns expected. Kinds that got none
  are the comparison: if both fall alike, the checks did nothing.
- **One case only.** 63 of 95 today. After two months, the same count on new problems should be lower.
- **Cost.** Seconds added to a push by these checks, and tokens spent on sorting.
- **Use.** Whether the owner comes back within 30 days without being reminded.

## Its reasons to drop it, and what came of them

1. Fewer than 80 in 100 listed fixes are real after tracing. **78 here,** so no list is shown as a
   result.
2. Checks for the three largest kinds would have stopped fewer than a third of their fixes. **They
   stopped 5 of 28,** and 0 of the 9 kept aside, at 4, 20 and 17 s a run. The request for one check is
   dropped.
3. One pasted paragraph does as well. **It did,** so the search was dropped.
4. No kind that got a check does better than the kinds that got none. No longer asked: Atlas suggests none.
5. The checks add more time in a week than the problems would have cost. No longer asked, as 4.
