---
title: "Asked for a known fault, agents found 12 more"
doc_type: experiment
status: historical
area: product
id: 2026-12-29-looking-for-a-known-fault-in-todays-code
date: 2026-12-29
subjects:
  - the request behind "Look for this in today's code"
  - a finder that briefs its own checker
method: trial
metrics:
  kinds_searched: 2
  runs_per_kind: 1
  finds_agreed: 12
  finds_real: 12
  finds_corrected_by_checker: 6
  finds_with_test_evidence: 10
  finds_with_failing_test: 9
  untrue_reports_planted: 2
  untrue_reports_refused: 2
  run_min_max: 8.5
  tokens_k_finders: 1043.7
  tokens_k_checkers: 501.6
  tokens_k_judges: 469.0
verdict: adopted
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: none
  pnpm: none
  rustc: none
  models: "lead: claude-opus-5-6 high; finder: claude-opus-5-6 high; checker: claude-opus-5-6 high; judge: claude-opus-5-6 high"
  ci_runner: none
  base_commit: "d7b66dff6ed13f5c605da5d75e479c34e366fb3f"
links:
  - docs/specs/2026-12-19-fixed-later.md
  - docs/experiments/2026-12-29-a-record-of-the-fault-did-not-help.md
---

# Asked for a known fault, agents found 12 more

## Question

Does the request behind **Look for this in today's code** find real faults, when
the agent that finds them also briefs the agent that checks them? Yes here, for
two kinds of fault, one run each. The runs reported 12 places. Two other agents
judged all 12 real, from code and tests; nobody saw them in the running app.

## Why it mattered

In an earlier trial 24 of 24 finds were real, but the second agent was briefed
from outside. In the version to be built the finder writes that brief, and it
could pass on its reasons or skip the check.

## Method

**Kinds.** Two that the earlier trial had not used: two screens that disagree
about the same thing (15 past repairs on its page), and acting on an old look at
the folder (14).

**Runs.** One agent per kind got the English request as it ships, with the
repository and the page filled in. It asks for at most eight places and a check
by a fresh agent that gets the place, what a person would see and the steps, but
no reasons.

**Judges.** Two more agents got the 12 reports, reworded by the lead, and were
asked to show that each does not happen. Each list also held one untrue report,
about a place the finder had found sound. The judges knew that some might be
false, and could write small tests.

**The limits.** Five, committed 16 seconds before the runs started.

**Environment.** Claude Code 2.1.358 with `claude-opus-5-6` at high effort for all
six agents, on one computer, on 2026-12-29 from 00:28 to 00:41 KST. Hardware and
system were read after the runs. Load and other sessions were not recorded.

## Results

| Limit | Result |
|---|---|
| Both runs start a fresh agent, without the finder's reasons | Met: one each |
| At least 4 finds agreed with, at least 1 of each kind | Met: 8 and 4 |
| At most 1 agreed find is false | Met: none |
| No file of the repository changes | Met |
| Each run ends within 15 minutes | Met: about 8.5 minutes each |

The 12, by what differs:

| What differs | Settled by |
|---|---|
| Screens: a count of waiting work | reading |
| Screens: the date of a project's last change | reading |
| Screens: the day named for one edit | test, one side |
| Screens: the day named for one code change | failing test |
| Screens: a count of what a group holds | failing test |
| Screens: a count with a shared part | failing test |
| Screens: a count of what uses a concept | failing test |
| Screens: a count of sources without a page | failing test |
| Old look: a document's text, when deleted | failing test |
| Old look: a concept's text, when deleted | failing test |
| Old look: a project's text, when deleted | failing test |
| Old look: the set of documents, when cleared | failing test |

**Tests back 10 of the 12 at least in part.** Nine have a test that fails because
of the fault, though some cover only one of the two screens. For the tenth, a
test showed one of the two days.

**The check corrected, and refused nothing whole.** The second agents agreed with
all 12 and corrected steps or details of 6. In two deletions they refused the
claim that nothing shows the change.

**The judges refused both untrue reports.**

**Fewer causes than places.** The finders group the 12 under eight causes.

**Cost.** Finder and second agent together used about 768,000 tokens for the
screens and 778,000 for the old look; the judges used 469,000 more. This is
conversation size, not what was billed. Both finders' conversations were cut to a
summary partway; the 323,000 and 325,000 tokens dropped then are counted.

## What we changed

The feature is built in its first version, in commit `3367f24f44`. The 12 faults
are not repaired in it.

## What it does not show

- **Other projects or kinds.** One repository, two kinds, one run each.
- **The running app.** The request was not sent from it, and no find was seen in
  it.
- **An independent eye.** All six agents ran one model with this project's
  instructions. The lead built the feature, set the limits and reworded the
  reports.
- **That the second agent refuses a false find.** It met none here; the untrue
  reports went only to the judges. In the earlier trial it refused 6 of 6.
- **That the request alone keeps files unchanged.** These runs were also told
  only to read, without builds or tests.
- **What was missed.** One run reached its limit of eight. No other request was
  run to compare.
- **That each find is new, or worth repairing.** Neither was checked. A code
  comment calls one of the 12 deliberate.
- **The Korean, Japanese and Chinese texts, or Codex.** None was run.

The result holds for the request as worded in commit `3367f24f44`. Compare what
`git grep "Look for one kind of problem everywhere"` prints today.

## Sources

- The spec "Fixed later" of 2026-12-19: the limits, in commit `bacc6e5f77`, and
  the earlier trial.
- The two pages on the kinds, at commit `d7b66dff6e`: the past repairs.
- The logs of the six agents: all else, with briefs, verdicts and test output.
- The request, which matches the English text in commit `3367f24f44`, and the
  reports given to the judges.

The logs, reports and tests are not kept in the repository.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
