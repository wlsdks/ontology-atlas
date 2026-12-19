---
title: Working with coding agents, as practitioners report it
doc_type: research
status: current
area: process
date: 2026-12-19
---

# Working with coding agents, as practitioners report it

**Question.** What do people who ship with coding agents every day say works, and
what of it should we try?

**Answer.** Those who merge most do not review faster. They let checks
refuse wrong code and have agents run the product (S1), and they isolate the parts
where a mistake is costly (S2). For us the best next step is to replay our own past tasks before we keep a
change to an instruction, an effort level or a model (S3, S4).

We watched no talk. For conference talks we read the text the organiser publishes
on its own page, not a transcript. Nearly every figure is the speaker's own and
was not checked by anyone else.

## A month with 3,000 pull requests

By the organiser's account, Lauren Tan merged 3,127 pull requests in October 2026,
up from 68 in March, and her team 11,000 with about 0.5 % reverted. A fault
repaired in a later change is not in that share. What carries it: patterns that
cause defects are banned by a check, comments that excused workarounds were
removed, a list of user-visible functions and one command drive the running app,
releases are fuzzed, and a few hard parts are modelled formally, which she calls
early results (S1). Her tools are MIT licensed (S5).

## Worth trying here, in order

1. **Replay real tasks before keeping a setup change.** Run a few merged tasks
   with and without it, several times each (S3, S4). One public benchmark cited in
   S4 has skills raising success from 33.9 to 50.5 %, while skills a model wrote
   for itself did worse than none.
2. **Cut instructions to what the code cannot show.** Give the reason instead of
   capitals, and move a rule that must hold into a hook or check (S6). The people
   who build Claude Code describe fewer fixed limits and more context (S7).
3. **Test the undo as hard as the write.** Over 2,880 paired trials, recovery
   worked in 47 % of the runs that had first succeeded, and 54 % of the retries
   that mattered did the thing twice (S8). Our undo store and MCP writes deserve
   tests for a lost answer, a stop halfway and a retry.
4. **In a port, leave the old tests alone and run both versions** (S9).
5. **Give the pull request the hard questions:** how costly it is to reverse, and
   what was left behind. Ask what was hard even when the task succeeded (S10).
6. **Make review end.** Name the class of a fault, read only the new lines after
   the first passes, tie approval to one commit, and rethink after three rounds
   (S11).
7. **Turn repeated review comments into checks,** run beside the model's own review
   at first (S12).
8. **Look at commands through the agent's pipes.** A `tail` or `grep` after a
   command shows an option it lacks, and can hide a failure (S13).
9. **Send a failure back to the agent that made it** while it still has its
   context (S14).
10. **Find slow and unsteady checks by query:** failed then passed on one commit,
    main still failing, slower than before (S15).

## Where they disagree

- **Check before or after merging.** Uber keeps a separate verified line (S16),
  another speaker argues for pushing to main
  without the usual review (S17). Our faults can damage a person's files, so
  we check first.
- **Plan or try.** One speaker sizes the plan by how likely and how costly rework
  is (S18). We plan formats and prototype screens.
- **Unread code.** One team tried not reading it and struggled to recover (S19).
  In a study of 54 students, agents helped them finish a first version and
  harmed their understanding (S20).

## Ideas for Atlas this gave us

Each needs a plan of its own; none is decided.

1. **Where should this have been stopped?** Put each past fix on the path from
   edit to merge, show the earliest step that could have caught it, and prove the
   proposed check on the old commit. Anthropic tuned its reviewer on a year of
   incidents and reverts (S2).
2. **Does this rule still earn its place?** Replay the person's own merged tasks
   with and without one rule. In one study 23.0 % of 356 repositories had
   documentation that pointed at code no longer there (S21).
3. **What did it decide without you?** List the choices nobody asked for.
4. **Undo drill.** Practise loss and recovery on a copy.

## What stays unproven

- Which practice would cut our own defects most. Labelling about a hundred recent
  fixes by the check that should have caught them would settle it.
- Whether shorter instructions help here; item 1 would show it.
- A talk we could read only in part, or a claim that rested on somebody else's
  transcript, was left out.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [All code is slop (except mine)](https://ai.engineer/talks/O_zcc6Xl12g-all-code-is-slop-except-mine) | Lauren Tan, organiser's text, 2026-11-11 | 2026-12-19, part | organiser's terms: no redistribution; ideas only | The monthly counts and what carries them | ours | asserted |
| S2 | [Our PRs doubled every 45 days](https://claude.dev/blog/our-prs-doubled-every-45-days/) | Mohamed Hegazy, 2026-12-08 | 2026-12-19, part | no licence seen; ideas only | A reviewer tuned on incidents; risky code redesigned | ours | measured |
| S3 | [Factory engineering](https://ai.engineer/code/2026/talks/zach-lloyd) | Zach Lloyd, organiser's text, 2026-11 | 2026-12-19, part | organiser's terms: no redistribution; ideas only | Run representative tasks with and without a change | ours | asserted |
| S4 | [Don't ship skills without evals](https://ai.engineer/talks/0vphxNt4wyk-dont-ship-skills-without-evals) | Philipp Schmid, organiser's text, 2026-07 | 2026-12-19, part | organiser's terms: no redistribution; ideas only | Several runs each; the benchmark figures he cites | ours | asserted |
| S5 | [pstack](https://github.com/cursor/plugins/tree/main/pstack) | Lauren Tan, undated | 2026-12-19, part, api | MIT (`pstack/LICENSE`) | It exists and is open; nothing taken | ours | rule |
| S6 | [Rethinking Claude Code best practices](https://claude.dev/blog/rethinking-claude-code-best-practices/) | Lydia Hallie, 2026-12-16 | 2026-12-19, part | no licence seen; ideas only | Reasons instead of capitals | ours | asserted |
| S7 | [A fireside chat with Cat and Thariq](https://simonwillison.net/2026/Jul/21/cat-and-thariq/) | Simon Willison, 2026-07-21 | 2026-12-19, part | no licence seen; ideas only | Fewer fixed limits, more context; published by the moderator himself | ours | asserted |
| S8 | [An agent's change is not safe until its recovery has been tested](https://ai.engineer/code/2026/talks/online-undo-button) | Tanmay Sah and Dolly Sah, organiser's text, 2026-11-11 | 2026-12-19, part | organiser's terms: no redistribution; ideas only | Recovery and repeated effects over 2,880 trials | ours | measured |
| S9 | [Choose the project you can verify](https://ai.engineer/code/2026/talks/jarred-sumner) | Jarred Sumner, organiser's text, 2026-11 | 2026-12-19, part | organiser's terms: no redistribution; ideas only | Old tests judge the port | ours | asserted |
| S10 | [Closing the agentic loop](https://ai.engineer/talks/Zo4hSRXD1Ww-closing-agentic-loop) | Kent C. Dodds, organiser's text, undated | 2026-12-19, part | organiser's terms: no redistribution; ideas only | Questions a form should ask | ours | asserted |
| S11 | [Solving code review](https://claude.dev/blog/solving-code-review-at-anthropic/) | Addy Osmani, 2026-10-15 | 2026-12-19, part | no licence seen; ideas only | How a review comes to an end | ours | asserted |
| S12 | [Fighting slop](https://ai.engineer/talks/Hs6nyeN5-bw-fighting-slop) | Ankit Jain, organiser's text, undated | 2026-12-19, part | organiser's terms: no redistribution; ideas only | Rules from a year of comments; he sells such a tool | ours | asserted |
| S13 | [Your agent hates your CLI](https://ai.engineer/code/2026/talks/online-ayush-cli) | Ayush Bhardwaj, organiser's text, 2026-11 | 2026-12-19, part | organiser's terms: no redistribution; ideas only | What pipes tell about a command | ours | asserted |
| S14 | [Replace your CI with a merge queue](https://blog.exe.dev/replace-your-ci) | David Crawshaw, 2026-06-07 | 2026-12-19, part | no licence seen; ideas only | Failures go back while the context lives | ours | asserted |
| S15 | [Self-driving CI](https://posthog.com/blog/self-driving-ci) | PostHog, 2026-10-28 | 2026-12-19, part | no licence seen; ideas only | Three queries that find bad checks | ours | asserted |
| S16 | [Green pull requests can still break the trunk](https://ai.engineer/code/2026/talks/online-uber-merging) | Uber, organiser's text, 2026-11 | 2026-12-19, part | organiser's terms: no redistribution; ideas only | A separate verified line | ours | asserted |
| S17 | [Build the company around the agent](https://ai.engineer/code/2026/talks/quinn-slack) | Quinn Slack, organiser's text, 2026-11 | 2026-12-19, part | organiser's terms: no redistribution; ideas only | The case for pushing to main without the usual review | ours | asserted |
| S18 | [Pressure in both directions](https://ai.engineer/code/2026/talks/dexter-horthy) | Dex Horthy, organiser's text, 2026-11-12 | 2026-12-19, part | organiser's terms: no redistribution; ideas only | Planning sized by the cost of rework | ours | asserted |
| S19 | [Why software factories fail](https://ai.engineer/talks/Ib5GBkD555M-why-software-factories-fail) | Dex Horthy, organiser's text, 2026-07 | 2026-12-19, part | organiser's terms: no redistribution; ideas only | What not reading the code led to | ours | asserted |
| S20 | [(Im)paired programming](https://arxiv.org/abs/2607.26375) | Nishant Balepur and others, 2026-07-29 | 2026-12-19, part | CC BY 4.0 | More finished, less understood | ours | measured |
| S21 | [Context rot](https://arxiv.org/abs/2606.09090) | Christoph Treude and Sebastian Baltes, 2026-06-08 | 2026-12-19, part | CC BY 4.0 | Share of repositories with stale references | ours | measured |
