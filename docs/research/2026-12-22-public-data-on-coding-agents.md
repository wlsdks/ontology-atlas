---
title: Public data on how people work with coding agents, and five problems it could show
doc_type: research
status: current
area: harness
date: 2026-12-22
---

# Public data on how people work with coding agents, and five problems it could show

**Question.** Which large public datasets show how developers really work with
coding agents, may be analysed by us, and could show a problem nobody has named?

**Answer.** Four are worth using: Microsoft's week of Copilot sessions (S1),
TraceLab's timings (S4), AIDev's agent pull requests (S7) and the public issue
trackers of the agents (S18). The first question we put to them was how often a
person sends a few words only to make a stopped agent go on, which we had found
counted for one person (S15), not for many. That count, and one on finished work
left unseen, have since been run, and both claims were rejected by the rule
fixed beforehand.

**How far to trust this.** The survey of datasets rests on documentation; no
dataset was downloaded for it. The two counts reported below were run
afterwards. Papers and web pages were read in part, through a fetching tool's
summary. The five questions, their limits and the word "push" are ours. "Not
found" means not found in our searches on this date. Nothing here is legal
advice.

## Datasets worth using

| | Copilot sessions | TraceLab | AIDev | Issue trackers |
|---|---|---|---|---|
| One row | One session, with its turns, model calls and tool calls (S1) | One model call, with session and person (S4) | One agent-opened pull request; side tables for commits, reviews, events (S7) | One issue |
| Size | 301,026 sessions, 1.19 million user turns (S1) | 665,453 calls, 8,058 sessions, 52 people (S5) | 7.69 million; about 361,000 from repositories with over 100 stars (S7) | 116,083 for Claude Code, 46,925 for Codex (S18) |
| Dates | 1 to 7 June 2026 (S1) | 23 September 2025 to 24 July 2026 (S5) | To 31 March 2026; start differs by agent (S7) | Claude Code from February 2025, live (S18) |
| Terms | CC BY 4.0; cite the paper (S1) | CC BY 4.0; credit the lab, do not try to identify anyone (S4) | Tagged CC BY 4.0, but each file and patch keeps its repository's licence (S7) | No open licence on the text; the API is allowed, and research use covers public, non-personal information and asks for open-access publications (S18, S19) |
| Our counts may be published | Yes, with credit | Yes, with credit | Yes, with credit; publish no text or code | Yes, if anyone can read the result; publish no issue text |
| Personal data | None by design: no text, paths or user ids (S1) | Pseudonyms; no text or paths (S4) | Login names, commit authors, messages, comments (S7) | Names and free text |
| How to stay clear of it | Nothing to remove | Report no figure for a single person | Read only the named columns; hash the numeric user id; never load `user`, `body` or `patch` | Fetch number, dates, labels and closing reason only |
| Download | One archive a day, 124 to 621 MB, 3.2 GB in all; no account (S1) | 160 MB database or 101 MB text; no account (S4) | 362 MB for the smaller table, about 22.4 GB in all; no account (S7) | Nothing in bulk. Counts come from the search API; a full pull needs a login for a workable rate |
| Known flaws | No person id, so sessions cannot be joined; sessions may be cut at the week's edges (our inference); a user reports that call times mark the end, not the start (S2) | 52 pseudonymous users; the paper, covering 43 of them, calls the trace the authors' own use (S5, S6) | Found by branch name or signature, so agent changes without one are missing (S7, S23); we found no human comparison table in the file list; some agents open requests as bots (S7) | Closing reasons show the maintainers' policy, see question 5 |

Addresses, all public:

- Copilot, smallest day:
  `https://github.com/Azure/AzurePublicDataset/releases/download/ghcp-coding-agent-2026/date.2026-06-06.tar.gz`
- TraceLab:
  `https://github.com/uw-syfi/TraceLab/releases/latest/download/syfi_coding_trace.duckdb`
- AIDev: `pull_request.parquet` in the file list of the dataset page (S7)
- Trackers:
  `https://api.github.com/search/issues?q=repo:<owner>/<name>+is:issue`

**Useful beside them.** The 2026 Stack Overflow survey: one row per respondent,
122 MB, no account, under the Open Database License. Counts may be published
with credit; a changed copy of the database, if shared, must keep that licence
(S11). Its AI questions cover tools, trust, usefulness, tasks, cost and memory.
We read 12 of the 27; none of those asks what people redo, wait for or gave up,
so on what we read it can give background but not the finding.

**Left out.**

- SWE-chat, the closest to our purpose, makes you log in and share account
  details (S13). Its paper is still useful (S12).
- Trace Commons holds 30 sessions with full prompts (S22).
- JetBrains' survey page and one more trace set refused us (S25, S26).
- The Stack Overflow question dump sits on a site our list leaves to a person.
- GH Archive's page states no licence for the data (S27).
- Two sets of agent instruction files are on Zenodo. One is under CC BY 4.0; we
  did not find the data licence of the other (S20, S21).

## Five questions

The limits below are set before any data is opened, so the result cannot move
them. Questions 1 and 3 have since been run; see [the
results](#what-the-first-two-counts-said).

### 1. The push: who keeps the agent going?

- **Count.** Turns that open with at most 5 tokens of new user text, after a
  turn that ended without the person cancelling it. Repeat with 3 and 10.
- **Data.** Copilot sessions: `initiator_type`, the last `UserMessage` entry and
  its `token_len`, `result`, `auto_continue`, tool `status`. Repeat on TraceLab
  with `content_chars` (not documented in the README, unconfirmed) of each
  `user_message`, which also shows how many people
  do it.
- **Against chance.** Shuffle message lengths within each session. Then compare
  the work done after a push with the work done after a full instruction. If
  both bring equal work, the person added permission and no information.
- **No problem if** pushes are under 2 % of follow-up turns, or come no more
  often after a turn with a failed tool than after a clean one.
- **Already known.** In 26 long sessions of one developer, messages under 12
  characters rose from 31 % at the start to 48 % late on (S15). The parts we
  read of three larger studies give no figure (S3, S12, S14).
- **Weak point.** Length cannot tell "go on" from "yes" to a real question, and
  the stored length may include text the tool adds. If hardly any message is
  short, the Copilot field cannot answer this, and TraceLab decides.

### 2. Sent again: how often is the same job handed over twice?

- **Count.** Pairs of agent requests by the same person in the same repository
  within 24 hours, with nearly the same title, where the first was closed
  unmerged or is still open.
- **Data.** AIDev `pull_request`: `user_id`, `repo_id`, `agent`, `title`,
  `created_at`, `closed_at`, `merged_at`. Leave out agents that open requests as
  bots.
- **Against chance.** Title pairs by the same person in the same repository from
  random other weeks, and pairs that follow a merged request.
- **No problem if** the rate after an unmerged request equals the rate after a
  merged one, or most pairs were both merged, which means a series.
- **Already known.** Of 562 rejected agent requests sorted by hand, 142 were
  duplicates and 228 got no reviewer (S8). A tool that warns of duplicates skips
  the same author's, because those follow-ups cause most of its false alarms
  (S10). So the pairs we want have been treated as noise.

### 3. Finished and unseen: is the agent waiting while the person is busy elsewhere?

- **Count.** Minutes in which one session has finished and the same person sends
  a message in another session before coming back.
- **Data.** TraceLab: `user`, `session_id`, `event_type`, `timestamp`; the
  README does not document the last two (unconfirmed).
- **Against chance.** Shift each person's sessions against each other in time by
  a random amount, keeping the hours of the day.
- **No problem if** the person returns as fast when working elsewhere as
  otherwise.
- **Already known.** The person's part is 92 % of session time in TraceLab's
  June 2026 snapshot (4,265 sessions, 43 users), or 64 % when each gap is capped
  at an hour (S6). The median gap between Copilot turns is 7.4 minutes (S3). In
  a study that watched 11 developers, four asked the agent whether it was still
  running, and one set ten-minute timers (S16). We found nothing that separates
  "away" from "here, but did not know".
- **Weak point.** 52 pseudonymous users (S5); it can suggest, not prove.

### 4. The same last touch: which small repair do people make by hand every time?

- **Count.** In merged requests of Copilot and Devin, files changed by a person
  after the agent's last commit, and how often the same file returns in the same
  repository.
- **Data.** AIDev `pr_commit_details` (`pr_id`, `sha`, `author`, `filename`,
  `changes`). The order comes from `pr_timeline`, because the commit tables hold
  no date (S7; these columns and the missing date are unconfirmed). Turn
  `author` into bot or person while reading and drop the name.
- **Against chance.** The share of the same file in the agent's own commits
  there.
- **No problem if** people's last changes are spread as widely as the agent's.
- **Already known.** In merged agent requests, Codex excluded, agents write on
  average at least 79 % of the commits, and verified repairs within 30 days
  follow 3.7 % of agent merges against 2.3 % of human ones (S9). Which repair
  repeats was not reported.

### 5. Stopped asking: which closed requests does somebody else file again?

- **Count.** For each `area:` label in the Claude Code tracker, new issues per
  month after similar ones were closed for inactivity.
- **Data.** Issue number, dates, labels, closing reason.
- **Against chance.** The same areas after issues closed as completed.
- **No problem if** new issues fall equally after both kinds of closing.
- **Already known.** Our count today: 62,795 of 116,083 issues (54 %) were
  closed as not planned, and 45,220 of those carry the `stale` label. Only
  16,644 (14 %) were closed as completed. Codex closed 6 % as not planned and
  has 65 % open (S18). The gap shows two closing policies, not two kinds of
  user. A study of 3,864 bugs in these trackers does not mention automatic
  closing (S24).
- **Weak point.** The weakest of the five: a label is a coarse topic, and people
  who stop asking leave no row.

**Not worth asking again.** Instruction files that only grow have been studied
in 1,867 repositories: a fitted model puts the share of instructions never
removed at 74.5 % (S17). Broken instructions have been measured too: 38 % of
16,118 visible disputes. That study says what we need to hear: people who
quietly work around a problem leave no trace in its data (S14).

## What the first two counts said

Both claims were rejected by the rule fixed beforehand.

**Question 1, the push.** The data is the Azure Public Dataset's Copilot
coding-agent sessions, by Microsoft Azure, CC BY 4.0 (S1).

| | Saturday 6 June | Friday 5 June |
|---|---|---|
| Sessions / follow-up turns read | 10,674 / 26,554 | 47,863 / 114,272 |
| Follow-ups of at most 5 tokens | 13.9 % | 9.7 % |
| Same share, after a failed last tool | 14.5 % | 8.5 % |
| Same share, after a last tool that worked | 13.4 % | 9.5 % |
| Sessions with follow-ups holding one / three or more short ones | 31.7 % / 7.8 % | 24.0 % / 4.7 % |
| Model calls and tools after a short / a longer message, median | 5, 4 / 4, 4 | 5, 4 / 4, 3 |
| Wait before a short / a longer message, median minutes | 1.1 / 3.0 | 1.2 / 3.5 |

The rule was no problem if pushes are under 2 % of follow-ups, or no more common
after a failed tool. They pass the first limit and fail the second on the larger
day, so the claim falls. One day alone would have given the wrong answer. What
held on both days, and was not the question: about one follow-up in ten is a few
words, and it starts as much work as a full instruction, sent sooner. The data
cannot say whether it answered a question or only said "go on". The 15 to 16 %
of turns that carry no message length are left out.

**Question 3, finished and unseen.** The data is TraceLab, by the SyFI Lab,
University of Washington, CC BY 4.0 (S4): 52 pseudonymous people, 8,058 sessions
and 75,462 returns within 8 hours, with 9,084 ends left out.

| | Busy in another session | Not busy |
|---|---|---|
| Ends | 34,312 (45.5 %) | 41,150 |
| Median wait, minutes | 1.22 | 2.06 |
| Waits over 10 minutes | 11.1 % | 14.9 % |

The ratio of busy to not busy was 0.59, and the claim needed 1.25 or more.
Sessions moved by whole days give 0.51 to 1.06, so the real figure is what
chance gives. Among the 37 people who qualify, the median ratio is 0.77, and 14
are above 1. So a busy person does not leave finished work waiting longer: being
at the desk is what matters. Not shown is whether they knew it had finished. A
message may have been written by a program, which would make "busy" look faster.
This is one group of heavy users, not developers in general.

## First-hand accounts of such a discovery

| Account | What was seen |
|---|---|
| Joel Spolsky on Excel (S28) | On visits to dozens of customers almost nobody calculated; they were making tables. |
| Sumit Gulwani on Flash Fill (S29) | A seatmate on a plane could not merge two name columns; he then found hundreds of similar requests for help. |
| Nelson Elhage on fast tools (S30) | When code search became instant, people refined a search step by step, which he had rarely seen elsewhere. |
| Alberto Bacchelli and Christian Bird on review (S31) | People said review finds defects; the comments held fewer of those than expected, and understanding the change was the main work. |
| METR on speed (S32) | Developers felt 20 % faster with AI and were 19 % slower. METR now marks the figures as out of date. |
| Dan Luu on broken things that seem normal (S33) | New people object, hear that it is known, and stop objecting. |
| Patrick Riggs on waiting for review at Meta (S34) | The median looked fine; the slowest quarter was what made engineers unhappy. |
| Yi-Hung Chou and others on watching developers with agents (S16) | Some were surprised by how much of their time went into prompting and switching windows. |
| Julia Evans on Git (S35) | In informal polls, 48 % did not know that the two sides of a conflict swap in a rebase. |

## Where to start

The plan to start with question 1 on the smallest Copilot day, and to repeat it
on 5 June, has been carried out; no TraceLab repeat of question 1 is reported.

What would settle the rest: opening the files for questions 2, 4 and 5. Until
then their columns are known only from documentation, and some for question 4
are unconfirmed even there.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [GitHub Copilot coding agent traces 2026](https://github.com/Azure/AzurePublicDataset/blob/master/GitHubCopilotCodingAgentDataset2026.md) | Microsoft Azure, 2026-10-01 | 2026-12-22, full, api | CC BY 4.0; asks to cite the paper, S3 | Row, size, fields, terms, files | ours | rule |
| S2 | [Issue 73 on that dataset](https://github.com/Azure/AzurePublicDataset/issues/73) | A user of the data, 2026-11-29 | 2026-12-22, full, api | GitHub terms; ideas only | Call times seem to mark the end; unanswered | ours | measured |
| S3 | [Agentic coding in the wild](https://arxiv.org/abs/2608.00101) | Banruo Liu and others, 2026-08 | 2026-12-22, part | CC BY-NC-SA 4.0; ideas only | Median gap between turns; nothing on short messages in the part read | ours | measured |
| S4 | [TraceLab](https://github.com/uw-syfi/TraceLab) | SyFI Lab, University of Washington, 2026-07-24 | 2026-12-22, part, api | Data CC BY 4.0, code Apache-2.0 | Row, fields, terms, files | ours | rule |
| S5 | [TraceLab site](https://tracelab.cs.washington.edu/) | SyFI Lab, undated | 2026-12-22, part | Data CC BY 4.0 (S4) | Size, users, dates covered | ours | asserted |
| S6 | [TraceLab paper](https://arxiv.org/abs/2606.30560) | SyFI Lab, 2026-06 | 2026-12-22, part | CC BY 4.0 | Share of human time; the authors' own use | ours | measured |
| S7 | [AIDev](https://huggingface.co/datasets/hao-li/AIDev) | Hao Li and others, 2026-12-21 | 2026-12-22, part | CC BY 4.0 tag; source repositories keep their licences | Row, size, columns, terms, flaws | ours | rule |
| S8 | [Where do AI coding agents fail?](https://arxiv.org/abs/2601.15195) | Ramtin Ehsani and others, 2026-01-21 | 2026-12-22, part | CC BY 4.0 | Duplicates and missing reviewers | ours | measured |
| S9 | [Who finishes the job?](https://arxiv.org/abs/2609.26847) | See the arXiv page, 2026-09 | 2026-12-22, part | CC BY-SA 4.0; ideas only | Who commits and who repairs | ours | measured |
| S10 | [Jinx](https://arxiv.org/abs/2612.07624) | See the arXiv page, 2026-12 | 2026-12-22, part | paper licence not checked; ideas only | Same-author pairs skipped as noise | ours | measured |
| S11 | [Stack Overflow developer survey](https://github.com/StackExchange/Survey) | Stack Exchange, 2026-12-01 | 2026-12-22, part, api | ODbL 1.0, contents DbCL 1.0 | Terms, size, questions asked | ours | rule |
| S12 | [SWE-chat paper](https://arxiv.org/abs/2604.20779) | See the arXiv page, 2026-04 | 2026-12-22, part | CC BY 4.0 | No figure on short messages in the part read | ours | measured |
| S13 | [SWE-chat dataset page](https://huggingface.co/datasets/SALT-NLP/SWE-chat) | SALT-NLP, 2026-10-02 | 2026-12-22, part | ODC-BY tag; login and shared account details needed | Why we left it out | ours | rule |
| S14 | [How coding agents fail their users](https://arxiv.org/abs/2605.29442) | See the arXiv page, 2026-05 | 2026-12-22, part | CC BY 4.0 | Visible disputes; silent workarounds missing | ours | measured |
| S15 | [The verification-stopping asymmetry](https://arxiv.org/abs/2612.31933) | Wenhui Jin and Wutong Sun, 2026-12-19 | 2026-12-22, part | CC BY 4.0 | Short messages of one developer | ours | measured |
| S16 | [Developers as managers of AI agents](https://arxiv.org/abs/2610.33588) | Yi-Hung Chou and others, 2026-10 | 2026-12-22, part | CC BY-NC-ND 4.0; ideas only | Asking whether the agent still runs | ours | measured |
| S17 | [Why does CLAUDE.md keep growing?](https://arxiv.org/abs/2608.11095) | Kushal Chakrabarti, 2026-11-20 | 2026-12-22, part | CC BY 4.0 | Instructions seldom removed | ours | measured |
| S18 | [Issues of Claude Code](https://github.com/anthropics/claude-code/issues), [of Codex](https://github.com/openai/codex/issues) | Our counts, 2026-12-22 | 2026-12-22, part, api | GitHub terms; no issue text read | Number by closing reason and label | ours | measured |
| S19 | [GitHub acceptable use policies](https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies) | GitHub, undated | 2026-12-22, part | terms page | API and research use, personal data | ours | rule |
| S20 | [A dataset of agentic coding tool configurations](https://arxiv.org/abs/2605.08435) | See the arXiv page, 2026-05-08 | 2026-12-22, part | Data CC BY 4.0 by its abstract page | Exists, on Zenodo | ours | asserted |
| S21 | [AgentTorrent](https://arxiv.org/abs/2611.15436) | Sebastian Baltes and others, 2026-11-11 | 2026-12-22, part | Paper CC BY 4.0; data licence not found | Exists, on Zenodo | ours | asserted |
| S22 | [Trace Commons](https://huggingface.co/datasets/trace-commons/agent-traces) | Trace Commons, undated | 2026-12-22, part | CC BY 4.0; code inside keeps its licence | Why we left it out | ours | rule |
| S23 | [Promises and perils of mining agent activity](https://arxiv.org/abs/2601.18345) | Romain Robbes and others, 2026-01 | 2026-12-22, part | paper licence not checked; ideas only | Many agent changes carry no mark | ours | measured |
| S24 | [Engineering pitfalls in AI coding tools](https://arxiv.org/abs/2603.20847) | See the arXiv page, 2026-03 | 2026-12-22, part | CC BY 4.0 | Automatic closing not treated | ours | measured |
| S25 | [State of developer ecosystem 2026](https://blog.jetbrains.com/research/2026/11/state-of-developer-ecosystem-2026/) | JetBrains, 2026-11 | 2026-12-22, refused | not seen | nothing | none | none |
| S26 | [Skein coding agent traces](https://huggingface.co/datasets/skein-community/coding-agent-traces) | Skein community, undated | 2026-12-22, refused | not seen | nothing | none | none |
| S27 | [GH Archive](https://www.gharchive.org/) | GH Archive, undated | 2026-12-22, part | no data licence on the page | Why we left it out | ours | asserted |
| S28 | [How Trello is different](https://www.joelonsoftware.com/2012/01/06/how-trello-is-different/) | Joel Spolsky, 2012-01-06 | 2026-12-22, part | no licence seen; ideas only | Excel used for tables | ours | asserted |
| S29 | [Flash Fill gives Excel a smart charge](https://www.microsoft.com/en-us/research/blog/flash-fill-gives-excel-smart-charge/) | Douglas Gantenbein, 2013-02-12 | 2026-12-22, part | no licence seen; ideas only | The question on the plane | ours | asserted |
| S30 | [Reflections on software performance](https://blog.nelhage.com/post/reflections-on-performance/) | Nelson Elhage, 2020-02-02 | 2026-12-22, part | CC BY 4.0 | Speed changes how people search | ours | asserted |
| S31 | [Expectations, outcomes, and challenges of modern code review](https://www.microsoft.com/en-us/research/publication/expectations-outcomes-and-challenges-of-modern-code-review/) | Alberto Bacchelli and Christian Bird, 2013-05 | 2026-12-22, part | no licence seen; ideas only | Review is less about defects than people say | ours | measured |
| S32 | [Early-2025 AI and experienced developers](https://metr.org/blog/2025-07-10-early-2025-ai-experienced-os-dev-study/) | METR, 2025-07-10 | 2026-12-22, part | no licence seen; ideas only | Felt faster, measured slower | ours | measured |
| S33 | [Normalization of deviance](https://danluu.com/wat/) | Dan Luu, undated | 2026-12-22, part | no licence seen; ideas only | Newcomers stop objecting | ours | asserted |
| S34 | [Improving code review time at Meta](https://engineering.fb.com/2022/11/16/culture/meta-code-review-time-improving/) | Patrick Riggs, 2022-11-16 | 2026-12-22, part | no licence seen; ideas only | The slowest quarter mattered | ours | measured |
| S35 | [Git poll results](https://jvns.ca/blog/2024/03/28/git-poll-results/) | Julia Evans, 2024-03-28 | 2026-12-22, part | copyright line only; ideas only | Conflict sides swap unnoticed | ours | measured |
