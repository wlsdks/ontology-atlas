---
title: How to build a research agent
doc_type: research
status: current
area: harness
date: 2026-12-19
---

# How to build a research agent

**Question.** What makes one research agent's answer trustworthy, and which of
that can Claude Code enforce for us?

**Answer.** Three steps have the best evidence: write the answer from one note
per source, have a fresh reader compare each claim with its link, and stop when
searching brings nothing new (S1, S2, S3). The rest is asked of the agent in its
instructions. Which sites it opens is not asked but enforced, with one hook that
Claude Code also runs for its built-in web agent (S4).

The result is `.claude/agents/web-researcher.md`, `.claude/agents/citation-checker.md`
and `.claude/hooks/block-refused-source.sh`.

## Method, strongest evidence first

1. **One note per source, and the text written from the notes.** In one
   system mistakes were rare in extracts from a single page (3.8 %) and common in
   the notes an agent made from several (70.8 %). Working from extracts raised the precision of citations from
   87.6 to 94.1 (S1).
2. **A fresh reader for every citation.** In one study more than 94 % of links
   worked, while only 39 to 77 % of the claims beside them were supported (S2).
   Taking the checking step out of one system lowered its citation score from
   77.7 to 68.9 (S5). Cheaper models stay competitive at this, and most
   models, large or small, reject claims that are in fact supported (S6). So ours
   runs on a cheaper one and is warned about that.
3. **Stop when nothing new comes.** A controller that watched for novelty gained
   3 points on average with 14 fewer searches (S3). In S2 support fell from 80 to
   58 % for one model as its calls rose from 2 to 150. "Two rounds without
   anything new" is our number, not a measured one.
4. **Restrictions are written first and read again last.** In four
   of five systems agents forgot a restriction far more often than they acted
   against it (S7).
5. **A written ranking of kinds of source.** Anthropic saw its agents prefer
   pages made for search engines (S8), and models keep favourite sources even
   when told not to (S9). So the ranking is a list, not a call to be unbiased.
6. **A separate look at the date.** How fresh a page is hardly goes with its
   other signs of quality (S10).
7. **One search for the opposite.** A single plausible false page lowered four
   strong models by 66 to 88 points, and a general request to verify helped only
   in part, from 12 to 28 right answers of 100 for one model (S11). We found no study of this step alone.
8. **Text in a page is data.** A planted invented measure made the attacker's
   choice win in 16 to 28 % of reports, and detectors missed it. Marking claims
   that only one site makes helped a little, from 20 to 15 %, and two sites
   together defeat it (S12).
9. **Say what stays unproven.** OpenAI names weak calibration of its own
   confidence as a limit of its research agent (S13).

## One agent or several

Anthropic reports that several agents beat one by 90.2 % on its own test, at
about 15 times the tokens of a chat, and that the gain is small where the parts
of a task depend on each other (S8). Its general advice is to start simple (S14).
We use one, without the right to start others.

## What Claude Code gives us

- A hook before a web fetch also runs for the built-in web agent, and the
  input of a hook names the subagent that made the call (S4, S15). So one entry in the
  project settings covers everyone, and can hold the web-researcher's shell to
  reading commands. We ran both on version 2.1.351 and they refused as intended.
- Hooks written in an agent's own file need the folder to be trusted first and do
  not count a headless run as trust (S15). We therefore did not use them.
- Rules about web fetches do not stop a shell command such as `curl` (S16), so
  the hook reads both.
- A search tool cannot be limited by site (S16). What a search result shows stays
  outside our guard.
- A web fetch hands the agent a smaller model's account of the page (S4). An
  exact quotation needs a second reading.
- Anthropic says no browsing agent is immune to planted instructions (S17). Least
  rights is what remains: ours has no tool that writes to the repository.

## How we will know whether it works

Anthropic advises starting with 20 to 50 tasks taken from real failures (S18). We
start with the ten in
[`research-trials`](../../scripts/harness/research-trials/README.md), each with
one trap.

## What stays unproven

Nearly every figure above comes from one paper and one set of models, read in
part. None was repeated here. Whether our twelve habits help Atlas is open until
the trials have run on an agent with and without them.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Who is the agent to blame?](https://arxiv.org/abs/2608.24306) | Eran Hirsch and others, 2026-08-25 | 2026-12-19, part | arXiv default licence; facts only, no figure or text | Mistake rates of single and merged notes | ours | measured |
| S2 | [Cited but not verified](https://arxiv.org/abs/2605.06635) | Hailey Onweller and others, 2026-05-07 | 2026-12-19, part | CC BY 4.0 | Working links against supported claims | ours | measured |
| S3 | [When deep research agents stagnate](https://arxiv.org/abs/2608.15191) | Heydar Soudani and others, 2026-08-15 | 2026-12-19, part | CC BY 4.0 | Gain from stopping when nothing new comes | ours | measured |
| S4 | [Tools reference](https://code.claude.com/docs/en/tools-reference) | Anthropic, undated | 2026-12-19, part | no licence seen; facts only | Hooks on web fetches cover the web agent; a model reads the page | ours | rule |
| S5 | [VeriCite](https://arxiv.org/abs/2510.11394) | Haosheng Qian and others, 2025-10-13 | 2026-12-19, part | CC BY 4.0 | What removing the checking step cost | ours | measured |
| S6 | [Citation verifiers compared](https://arxiv.org/abs/2607.08700) | Ethan Leung and others, 2026-07-09 | 2026-12-19, part | CC BY 4.0 | Cheaper checkers are close; most checkers reject too much | ours | measured |
| S7 | [Why your deep research agent fails](https://arxiv.org/abs/2601.22984) | Yuhao Zhan and others, 2026-01-30 | 2026-12-19, part | CC BY 4.0 | Restrictions are forgotten more than broken | ours | measured |
| S8 | [Multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system) | Anthropic, 2025-06-13 | 2026-12-19, part | no licence seen; ideas only | The gain and cost of several agents; weak pages preferred | ours | measured |
| S9 | [Who do agents trust?](https://arxiv.org/abs/2602.15456) | Mohammad Aflah Khan and others, 2026-02-17 | 2026-12-19, part | CC BY 4.0 | Source preferences survive an instruction | ours | measured |
| S10 | [SourceBench](https://arxiv.org/abs/2602.16942) | Hexi Jin and others, 2026-02-18 | 2026-12-19, part | CC BY 4.0 | Freshness is its own sign | ours | measured |
| S11 | [DRNoise](https://arxiv.org/abs/2607.17291) | Jun Nie and others, 2026-07-19 | 2026-12-19, part | CC BY 4.0 | What one false page does | ours | measured |
| S12 | [Security of deep research agents](https://arxiv.org/abs/2611.20045) | Yang Luo and others, 2026-11-15 | 2026-12-19, part | arXiv default licence; facts only, no figure or text | What a planted measure does, and how little marking helps | ours | measured |
| S13 | [Introducing deep research](https://openai.com/index/introducing-deep-research/) | OpenAI, undated | 2026-12-19, part | no licence seen; facts only | Weak calibration is a stated limit | ours | asserted |
| S14 | [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents) | Anthropic, 2024-12-19 | 2026-12-19, part | no licence seen; ideas only | Start with the simplest arrangement | ours | asserted |
| S15 | [Hooks reference](https://code.claude.com/docs/en/hooks) | Anthropic, undated | 2026-12-19, part | no licence seen; facts only | The agent's name in the input; trust of hooks in agent files | ours | rule |
| S16 | [Permissions](https://code.claude.com/docs/en/permissions) | Anthropic, undated | 2026-12-19, part | no licence seen; facts only | Fetch rules miss the shell; search takes no site | ours | rule |
| S17 | [Defences against planted instructions](https://www.anthropic.com/research/prompt-injection-defenses) | Anthropic, 2025-11-24 | 2026-12-19, part | no licence seen; facts only | No browsing agent is immune | ours | measured |
| S18 | [Demystifying evals](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents) | Anthropic, 2026-01-09 | 2026-12-19, part | no licence seen; ideas only | How many tasks to start with, and from where | ours | asserted |
