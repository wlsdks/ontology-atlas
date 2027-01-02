---
title: By one vote among four AI readers, workarounds became "bypass code" in Korean
doc_type: experiment
status: historical
area: naming
id: 2026-12-20-workarounds-lens-name-test
date: 2026-12-20
subjects:
  - Workarounds lens
  - marketer
method: five-second-test
metrics:
  names_tested: 5
  readers_per_name_round_1: 2
  readers_round_2: 4
  correct_readings_winner_round_1: 2
  cheap_score_placeholder: 3
  cheap_score_winner: 2
  best_fit_votes_winner: 2
  best_fit_votes_runner_up: 1
  never_ship_votes_winner: 1
  never_ship_votes_dropped: 3
verdict: adopted
links:
  - docs/experiments/2026-12-19-rail-tab-names-five-second-test.md
  - commit 7d444c129a (integration branch for the lens, not yet on main)
  - docs/specs/2026-12-19-weeds-lens.md
environment:
  cpu_cores: none
  performance_cores: none
  memory_gb: none
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: none
  os: none
  node: none
  pnpm: none
  rustc: none
  models: "lead: opus unrecorded; readers: sonnet default"
  ci_runner: none
  base_commit: none
---

# By one vote among four AI readers, workarounds became "bypass code" in Korean

## In short

Our app counts the places in a codebase where a problem was patched, deferred or hidden instead of fixed. We wanted
a Korean name for that count that a reader understands at a glance and that does not sound cheap in a paid tool.
Five names went to AI readers, two readers a name, and three of the names tied. Four new readers then chose among
those three, and "bypass code" got 2 votes against 1 for each of the others.

We adopted it. The result is thin: one vote decided it, and the readers were language models, not people who use the
app.

## Why we asked

Our desktop app, Ontology Atlas, draws a map of a codebase. One view of that map, called Workarounds in English,
shows such places, and a small label carries their number. The first Korean name meant roughly "patch-up job". To
the maintainer that sounded cheap, so it had to change before the release.

## How we tested

The agent that writes our product copy proposed names, and dropped one English candidate because it took the word to
be a registered trademark. Our documents are in English, so the Korean names stand here by their meaning:

| Id | Korean name, by its meaning | English label shown beside it |
|---|---|---|
| A | patch-up job (the first name) | "Workarounds" |
| B | makeshift measure (the copy agent's own choice) | "Stopgaps" |
| C | problems put off | "Put-off problems" |
| D | bypass code | "Workarounds" |
| E | problems covered over | "Papered over" |

In the first test, each name went to 2 fresh agents without files or tools. A reader saw one name only, as a row in
the View menu and as a label on the map with a number. It said what the number counts, when it would open the view,
and whether the number should go down. It also scored from 1 to 5 how much the name blames and how cheap or
unprofessional it sounds. An answer was correct if it named code that patches, defers or hides a problem, and wrong
if it named bugs, tasks or TODOs in general.

The name with the most correct answers and the most answers of "down" would win, then the less cheap one, then the
one that blames less. A blame score of 4 or more put a name out.

That test ended in a tie, so we added a second. Four fresh readers saw a one-sentence definition of what is counted
and the three tied names, in changing order. They picked the name that fits best, the most professional one for a
paid tool, and any they would never ship. The best fit would win, then the most professional, then the copy agent's
choice. Two votes for "never ship" put a name out.

The rules of each test were written down before any of its readers answered.

**Environment.** The readers ran on Claude Sonnet, without the repository, so this post names no machine and no
commit. The model's exact version, its effort setting and that of the main session were not recorded.

## What we found

### The first test did not decide

Both readers understood four of the five names. The old name was among them, but both its readers scored it 3 for
sounding cheap, where every other name got 2 from both. B, D and E came out equal on every measure, and the rule had
no further step. The one wrong answer came from a reader of C, "problems put off", who took the number for a count
of TODOs in general. The other scores stand under "Details".

### The second test chose "bypass code"

D got the most votes for the best fit, so no later step of the rule was needed. Each column counts votes of the four
readers, and a reader could reject more than one name:

| Id | Best fit | Most professional | Would never ship |
|---|---|---|---|
| B, makeshift measure | 1 | 2 | 0 |
| D, bypass code | 2 | 2 | 1 |
| E, problems covered over | 1 | 0 | 3 |

E was out with 3 votes for "never ship". Those readers said that it names the problem and not the code, reads as
blame, and is an idiom that translates awkwardly.

One reader would never ship D either. Some workarounds are legitimate, for example one around an external bug, and
the name brands those as problems too.

## What we changed

The Korean name became "bypass code" (commit 7d444c129a). The English name stays Workarounds, so that the keyboard
shortcut W and the word `workarounds` in the view's address still match it.

## What this does not show

- The readers were language models. We did not ask anyone who uses the app.
- There were 2 readers a name in the first test and 4 in the second, where one vote decided.
- We added the second test after we had seen the result of the first, though before any of its own answers. It also
  set another task: it gave a definition and three names side by side, where the first showed one name alone.
- A and D had the same English label beside them. We therefore believe that A's cheap score comes from the Korean
  word, but we did not test that.
- Whether people read "bypass code" as blame for a legitimate workaround was not measured, and the Japanese and
  Chinese names were not tested.

## Details

The first test, with two readers a name. The first two columns count readers. Blame and cheap are scores from 1 to
5, one from each reader, and a higher score is worse:

| Id | Correct | Should go down | Blame | Cheap |
|---|---|---|---|---|
| A | 2/2 | 2/2 | 2, 2 | 3, 3 |
| B | 2/2 | 2/2 | 2, 2 | 2, 2 |
| C | 1/2 | 2/2 | 2, 3 | 2, 2 |
| D | 2/2 | 2/2 | 2, 2 | 2, 2 |
| E | 2/2 | 2/2 | 2, 2 | 2, 2 |

In their own words, both readers of B found the name slightly scolding, and both readers of D found it neutral. One
reader of E heard something being hidden.

## Sources

- The plan, and the results of the first test with the readers' own words.
- The transcript of the main session, the agent that ran the tests: the votes of the second test and their reasons.
- The main session's notes: the maintainer's view of the old name, and the name dropped for its trademark.
- Commit 7d444c129a: the change of the name.
- The method is the one of [an earlier test of tab names](2026-12-19-rail-tab-names-five-second-test.md).

All but the commit and the earlier post are not public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT.

Follow-up (2026-12-20): a first-contact retest with 24 readers kept the name and found the "+3" change unclear [newer post](2026-12-20-workarounds-name-first-contact-retest.md).

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it opened by saying that three names had 2 of 2 correct readings. Its own table shows four; three of them tied on every measure.
