---
title: Which form of agent use fits which work
doc_type: research
status: current
area: process
date: 2026-12-22
---

# Which form of agent use fits which work

**Question.** In what form should a one-person product use AI agents, by kind of
task; does a team of specialists make a better product than one strong agent;
and what should our setup change?

**Answer.** Use one agent with good checks for connected work, parallel agents
for questions that do not depend on each other, and a second agent as judge where
it can run something. Whether specialists make a better whole at equal cost is
unknown: we found no such test of a finished product, and agent teams that talk
until they agree fall short of their best member. Titles have no dependable
effect; methods, missing facts and checks do. Autonomy should widen path by path,
on a record.

It builds on the [practitioner reports](2026-12-19-working-with-agents-what-practitioners-report.md)
and the [planner and designer study](2026-12-20-planner-designer-collaboration-for-agent-teams.md).
We read every page through a fetching tool's summary, and a separate agent then
checked each claim against its link: 27 of 34 were supported, 4 went too far and
are corrected here, and 3 pages (S32, S33, S34) did not open. Vendors measured much of
this on their own product, and most benchmarks used older models than ours.

## Best form by kind of task

The choice is our reading; the last column grades what lies under it.

| Kind of task | Best form | Evidence |
|---|---|---|
| Ordinary code change | One agent, checked by its own runs | measured: S1, S2, S3, our two fixtures |
| Hard bug with a reproduction | One agent, review and revise, then a fresh attempt | measured on small models: S4 |
| Broad research, separate audits | A lead with parallel subagents | measured: S2, S5 |
| Plan, screen, page, copy | Separate specialist drafts, one owner who decides, a judge at the running screen | account: S28; equal-cost result unknown |
| Change that is costly to undo | Writer plus a verifier that runs something | measured: S6, S7 |
| Port or build with a trusted reference | One unattended loop; more only if the work splits | account with counts: S8 |
| The same steps every time | A scripted workflow | weak: S7, S9 |
| Recurring maintenance | A scheduled single agent with a small output | opinion, about overnight feature builds: S10 |
| Choosing what to do | The person, from a short list | unknown |

## The nine forms

| Form | Wins on | Gain | Cost | Fails when | Evidence | Try |
|---|---|---|---|---|---|---|
| One long-running agent | Connected steps | Equals or beats several at equal reasoning tokens, on multi-hop reasoning questions (S1) | Lowest; a formation took about 16.9 times the tokens in one of our comparisons and more, by an unknown factor, in the other | Its context degrades (S1) | measured | T4 |
| Lead plus subagents | Independent, wide reading | 90.2 % better on an internal research test (S5) | About 15 times a chat's tokens, against 4 for one agent (S5) | Subagents rebuild the same understanding, or whole transcripts return to the lead (S11) | gain measured; clean context is a belief (S11) | T6 |
| Parallel attempts, one chosen | Checkable tasks | From 22.9 to 32.3 % with a reviewer as gate (S4) | 8.9 attempts on average (S4) | The selector is weak: one critic fell below the start (S4) | measured, small models | T5 |
| Generator plus verifier | Work with a signal to check | Revising after review: 22.9 to 38.4 % (S4); one production check added 1.5 points (S7) | 2.44 samples on average (S4) | Nothing can be run: judges then fail together (S6) | measured | T3 |
| Peers that message | None shown for coding | Success 30 % lower than alone (S3) | Ours: about 16M tokens for a one-line fix | Partners misjudge plans or break commitments (S3) | measured | T4 |
| Scripted workflow | Known steps in a fixed order | Fixed order with free roles beat a central coordinator by 14 % (S9) | Upkeep; not measured | The task leaves the script | weak: single-author papers (S7, S9) | T7 |
| Unattended loop | A goal a program can judge | A 100,000-line compiler in two weeks (S8) | Just under $20,000, nearly 2,000 sessions (S8) | The check is imperfect or the work is one lump; new work often broke old (S8) | account | T7 |
| Scheduled or triggered | Small, repeated upkeep | unknown | unknown; a night's output can outgrow review (S10) | Nobody reads the result | opinion | T7 |
| Expert persona | Tone and preference | No dependable gain in accuracy (S12) | Can lower accuracy (S13) | It stands in for a method | measured, older models | T1 |

Our figures come from the [second team trial](../experiments/2026-12-19-team-vs-single-round-2.md),
its first round and the [live trial](../experiments/2026-12-19-live-agent-teams-trial.md),
one run each.

## Do specialists make a better whole?

**Our experiments do not answer this.** They counted planted defects. They show
what a formation costs when it hunts for faults, not whether specialists make a
better page or feature.

**For the expectation.** A planner, builder and evaluator made a game editor
whose play mode worked; one agent alone made one whose main function was broken.
The team cost $200 against $9, the author judged both, and it was one run (S28).
Agent groups are reported to be more creative than single agents, and beat human
teams by a large margin (d = 1.50), through novelty rather than usefulness; the
page gives no figure against one agent and no budget (S29). On research, see S5.
Each of these spent more, or does not say.

**Against it.** Teams of agents matched or beat their average member but stayed
below the best. On three ranking tasks their gap to the best member ran from 17
to 113 %. Telling them who the expert was, as half of the twelve conditions did,
still left a gap of 17 to 110 %. On five knowledge
tests they were 8 to 38 % below what at least one member had right (S30). At
equal reasoning tokens one agent does as well or better on multi-hop reasoning
questions (S1). Groups holding split information solved about 30 % where one agent
with all of it solved 81 % (S31). One result is unconfirmed because its page did
not open: with volume and prompts matched, one agent gave more varied ideas (S32).

**What makes the gain:** separate work on separate information (S2, S5), a judge
that uses the running product (S28), and an executable signal (S6). A judge from a
different model family did better than one from the same family (S27). **What destroys it:** compromise towards
the middle (r = 0.55 and 0.69 with a larger loss) and more members (S30), and
wrong beliefs about a partner's plan (S3). Giving way was good when it was to the
real expert (r = -0.44 and -0.68, S30).

**Human teams.** S30 reports from earlier studies that people usually match their
expert once they know who it is; agents do not. A meta-analysis of 72 studies
ties team results to sharing information, which mixed groups do less (S33,
unconfirmed). What transfers, on our reading: hold different information, draft
before talking, and let the person who knows decide. What does not: the
expertise itself. Copies of one model with different titles know the same things
until they get different sources, tools or models.

**The form to test,** then, is not a meeting: each specialist drafts alone from its
own sources, one owner per question decides without averaging, and a separate
judge uses the result.

## Five answers

**1. Do expert personas help?** Not dependably. Over six models, expert roles
gave no reliable gain on hard questions; one model gained a little on one test
(S12). A matched expert role lowered coding scores for three small
instruction-tuned models and raised them for two small reasoning models (S13).
Neither study tested an agent with tools or a current frontier model. Skills
written by people raised success from 33.9 to 50.5 % (S14).

**2. Do self-written instructions help?** On average no: 1.3 points lower over
five setups, from -5.6 to +1.4 (S16). Skills piled up unchecked lost most of their
early gain; screening each and keeping only useful ones reached 72 % (S17).
Repository instruction files tended to lower success and cost over 20 % more
(S18); the full paper finds files written by developers did better than
machine-written ones, by a margin over no file that was not significant (S19). Against that, a pointer to bundled documentation raised one
vendor's scores by up to 32 points on an older model, and by up to 18 in its
current runs (S15). Our reading: a file earns its place with
facts the model cannot find. Test each with and without it, on tasks it was not
written from.

**3. When do several agents beat one?** Work that splits gained 80.9 % from a
central coordinator; every team form lost 39 to 70 % on sequential planning (S2,
whose page does not say whether tokens were equal). At equal reasoning tokens,
on multi-hop questions, several catch up when one agent's context degrades or
more compute is spent (S1). In S5, tokens alone
explained 80 % of the variation on one test, so part of the gain is spending.

**4. What limits throughput?** Deciding what may merge. One vendor's
data shows the median change growing from 46 to 102 lines in a year, and first
review taking twice as long where AI wrote over 80 % of the code as where it wrote
20 to 40 % (S20; not proof of cause). Anthropic's
product team sorted changes by risk, tested the sorter on past changes, and by
November merged about a third with no human review, keeping a person on billing,
user data, security and login. Reverts fell from 4.9 to 1.6 per 1,000 while volume
rose sevenfold (S21, its own account, no comparison group). Against going too far:
maintainers would refuse about half of the benchmark patches that passed the tests
(S22); those agents were older and got no feedback, and the maintainers accepted
only 68 % of the human originals.

**5. How much autonomy?** What a path's own record allows. With experience, full
auto-approval goes from about 20 to over 40 % of sessions and interruptions from 5
to 9 % of turns: people watch instead of approving each step (S23). Approval is a
weak record, since 93 % of prompts are accepted, and an automatic classifier
missed 17 % of 52 real overreaches (S24). By our arithmetic, 100 merges without a
fault show only a fault rate below about 3 %, at 95 % confidence. Count reverts
and later repairs per path.

## The belief that only a whole redesign pays

- **Copied titles add nothing: mostly supported** (S12). Agents choosing their own
  roles in a fixed order beat a coordinator, though weaker models needed structure
  (S9). Separate information, tools and permissions are real differences.
- **Redesign pays: supported once, for firms.** Of 515 startups, those shown how
  others reorganised production around AI found 44 % more uses and earned 1.9
  times the revenue, mostly at the top end (S25). They were taught where to look,
  which is not a full redesign.
- **"Only" and "whole": not supported.** No study we found compares a whole
  redesign with fixing one limit at a time. S21 fixed its limit, review.

## What we should change, by strength of evidence

1. **Spend checking effort on things that run.** Having written an answer makes a
   model about 11 points likelier to approve its own mistake; hiding the author
   changes under one point, and more judges add little (S6). Keep one fresh
   verifier on one-way changes and give it the app, a test or the old version.
2. **Keep a brief, skill or rule only after a paired run,** above all one an agent
   wrote (S16, S17). Load at most three a task: among
   skills people had curated, four or more gained 5.9 points, two or three 18.6
   (S16).
3. **Stop averaging in the design trio.** Drafts first, alone; one named owner per
   question; no round of mutual agreement (S30). Then run T4.
4. **Sort changes by risk and stop asking the owner to read the safe ones** (S21),
   after a test on our own history. S22 is the reason to begin narrowly.
5. **Write methods, not rank, into briefs:** steps, two good examples, sources
   nobody else has, and the check (S12, S14).

**Supported as it is:** one implementer by default, no standing verifier
formation, parallel agents for separate research questions. **Contradicted:**
messages between agents as a source of quality (S3, S30); the owner's review of
every pull request as the lasting gate (S21); hiding the author as what makes a
verifier independent (S6); the number of roles as a strength (S30).

## Trials of a day or less

| Id | Trial | Measure | Drop the idea if |
|---|---|---|---|
| T1 | Three old briefs, three runs each: expert line, no line, method with two examples | Blind ranking, tokens | The expert line wins |
| T2 | Five merged tasks with and without one rule, three runs each | Checks passed, tokens, corrections | No difference: delete the rule |
| T3 | Ten old faults: a verifier with the diff only, and one that runs the build | Caught, false alarms, tokens | Running adds no catch |
| T4 | Specialists against one strong agent, below | The owner's blind choice | See below |
| T5 | Five reproduced bugs: three revisions, or three fresh attempts | Fixed, tokens | Fresh attempts win at equal tokens |
| T6 | One audit: one agent, or three subagents at the same token limit | Findings that hold | One agent finds as much |
| T7 | One night, one agent, a goal a command can judge | Merged, repaired later, minutes to review | Review takes longer than doing it |

**T4.** Start with the download page. The team works in the form above. The single
agent gets the same sources, tools and checks, and the team's actual token count
as its limit, which it may spend on revising. A script strips names and shuffles
the order. The owner picks one, says why, and only then learns which was which.
One pair proves nothing: with no real difference the team still wins half the
time. Repeat on five small pages or sections; five of five happens by luck about
3 % of the time, four or more about 19 %. Keep each specialist's lone draft, so the
result can also be set against the best member. Keep the team form if it wins all
five, drop it at two or fewer, and otherwise call it undecided.

For change 4, label the last 200 merged changes by path and count later repairs.

## What stays unproven

- Whether specialists make a better product at equal cost; T4 is a first answer.
- Any persona effect in the model we use, and whether subagents pay by keeping the
  lead's context clean.
- Any result for scheduled agents. One vendor saw agent-made changes reverted 1.19
  to 3.50 times per 1,000 against 2.72 for people, not split by trigger (S26).
- The best-known review of human groups with split information refused us (S34).

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Single-agent LLMs outperform multi-agent systems under equal thinking token budgets](https://arxiv.org/abs/2604.02460) | Dat Tran, Douwe Kiela, 2026-04-02 | 2026-12-22, part | CC BY 4.0 | One agent matches or wins at equal tokens | ours | measured |
| S2 | [Towards a science of scaling agent systems](https://research.google/blog/towards-a-science-of-scaling-agent-systems-when-and-why-agent-systems-work/) | Yubin Kim, Xin Liu, 2026-01-28 | 2026-12-22, part | no licence seen; ideas only | Gain on split work, loss on sequential work | ours | measured |
| S3 | [CooperBench](https://iclr.cc/virtual/2026/10018462) | Arpandeep Khatua and others, ICLR 2026 workshop, undated | 2026-12-22, part | no licence seen; ideas only | Two cooperating agents do worse, and why | ours | measured |
| S4 | [SWE-Review](https://arxiv.org/html/2607.06065) | Ruoyu Wang and others, 2026-07-07 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Revision against repeated attempts | ours | measured |
| S5 | [How we built our multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system) | Jeremy Hadfield and others, 2025-06-13 | 2026-12-22, part | no licence seen; ideas only | Gain, token multiples, share explained by tokens | ours | measured |
| S6 | [What brings a verifier to reliability](https://neurips.cc/virtual/2026/173082) | Johnny Kozman and others, NeurIPS 2026, undated | 2026-12-22, part | no licence seen; ideas only | Authorship, hidden author, more judges, signal | ours | measured |
| S7 | [Where does agent reliability come from?](https://arxiv.org/abs/2607.17044) | Arunabh Dastidar, 2026-07-19 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Verification 1.5 points; scaffolding and routing more | ours | measured |
| S8 | [Building a C compiler with parallel agents](https://www.anthropic.com/engineering/building-c-compiler) | Nicholas Carlini, 2026-02-05 | 2026-12-22, part | no licence seen; ideas only | Scale, cost, need for a near-perfect check | ours | measured |
| S9 | [Drop the hierarchy and roles](https://arxiv.org/abs/2603.28990) | Victoria Dochkina, 2026-03-30 | 2026-12-22, part | CC BY 4.0 | Fixed order with free roles, 14 % | ours | measured |
| S10 | [Unattended overnight agentic builds](https://www.thoughtworks.com/radar/techniques/unattended-overnight-agentic-builds) | Thoughtworks, 2026-11-04 | 2026-12-22, part | no licence seen; ideas only | One agent is enough; the batch can outgrow review | ours | asserted |
| S11 | [The orchestrator's tax](https://martinfowler.com/articles/orchestrator-tax.html) | Rahul Garg, 2026-07-16 | 2026-12-22, part | no licence seen; ideas only | What fills the lead's context; benefit called a belief | ours | asserted |
| S12 | [Playing pretend: expert personas](https://gail.wharton.upenn.edu/research-and-insights/playing-pretend-expert-personas/) | Savir Basil and others, 2025-12-07 | 2026-12-22, part | all rights reserved; ideas only | No reliable accuracy gain over six models | ours | measured |
| S13 | [Expert personas improve alignment but damage accuracy](https://arxiv.org/html/2603.18507) | University of Southern California authors, 2026-03-19 | 2026-12-22, part | CC BY 4.0 | Mixed effect on coding by model type | ours | measured |
| S14 | [SkillsBench, conference version](https://neurips.cc/virtual/2026/poster/139353) | Xiangyi Li and others, NeurIPS 2026, undated | 2026-12-22, part | no licence seen; ideas only | Curated skills from 33.9 to 50.5 % | ours | measured |
| S15 | [Next.js agent evals](https://nextjs.org/evals/agents-md) | Next.js, 2026-12-12 | 2026-12-22, part | no licence seen; ideas only | A pointer to documentation, 43 to 75 % at most | ours | measured |
| S16 | [SkillsBench, first version](https://arxiv.org/html/2602.12670v1) | Xiangyi Li and others, 2026-02-13 | 2026-12-22, part | CC BY 4.0 | Self-written skills; gain by number of skills | ours | measured |
| S17 | [When self-evolution backfires](https://arxiv.org/abs/2608.05810) | Linfang Shang and others, 2026-08-06 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Unchecked skills lose their gain; screening keeps it | ours | measured |
| S18 | [Evaluating AGENTS.md](https://iclr.cc/virtual/2026/10018749) | Thibaud Gloaguen and others, ICLR 2026 workshop, undated | 2026-12-22, part | no licence seen; ideas only | Lower success, over 20 % more cost | ours | measured |
| S19 | [Evaluating AGENTS.md, preprint](https://arxiv.org/html/2602.11988) | Thibaud Gloaguen and others, 2026-09-29 | 2026-12-22, part | CC BY 4.0 | Machine-written against human files | ours | measured |
| S20 | [Code review bottleneck](https://getdx.com/blog/code-review-bottleneck/) | Scott Carey, DX, 2026-12-09 | 2026-12-22, part | no licence seen; ideas only | Size and wait; DX sells such analytics | ours | measured |
| S21 | [Our PRs doubled every 45 days](https://claude.dev/blog/our-prs-doubled-every-45-days/) | Mohamed Hegazy, 2026-12-08 | 2026-12-22, part | no licence seen; ideas only | Risk sorting, share without review, reverts | ours | measured |
| S22 | [Many SWE-bench-passing PRs would not be merged](https://metr.org/notes/2026-03-10-many-swe-bench-passing-prs-would-not-be-merged-into-main/) | Parker Whitfill and others, 2026-03-10 | 2026-12-22, part | all rights reserved; ideas only | About half refused; 68 % of human originals accepted | ours | measured |
| S23 | [Measuring AI agent autonomy in practice](https://www.anthropic.com/research/measuring-agent-autonomy) | Miles McCain and others, 2026-02-18 | 2026-12-22, part | no licence seen; ideas only | Auto-approval and interruptions by experience | ours | measured |
| S24 | [Claude Code auto mode](https://www.anthropic.com/engineering/claude-code-auto-mode) | John Hughes, 2026-03-25 | 2026-12-22, part | no licence seen; ideas only | Prompts accepted; overreaches missed | ours | measured |
| S25 | [Mapping AI into production](https://www.insead.edu/faculty-research/publications/working-papers/mapping-ai-production-a-field-experiment-firm) | Hyunjin Kim, Rembrand Koning, Dahyeon Kim, 2026 | 2026-12-22, part | no licence seen; ideas only | Field experiment with 515 startups | ours | measured |
| S26 | [Rise of the overnight agents](https://greptile.com/blog/rise-of-the-overnight-agents) | Daksh Gupta, 2026-05-05 | 2026-12-22, part | no licence seen; ideas only | Reverts per 1,000; Greptile sells review | ours | measured |
| S27 | [When does verification pay off?](https://arxiv.org/html/2512.02304) | Jack Lu and others, 2026-04-21 | 2026-12-22, part | CC BY 4.0 | Judges from another family beat the same family | ours | measured |
| S28 | [Harness design for long-running apps](https://www.anthropic.com/engineering/harness-design-long-running-apps) | Prithvi Rajasekaran, 2026-03-24 | 2026-12-22, part | no licence seen; ideas only | One agent against planner, builder and evaluator | ours | measured |
| S29 | [Multi-agent AI systems outperform human teams in creativity](https://www.microsoft.com/en-us/research/?p=1173692) | Tiancheng Hu and others, 2026-05 | 2026-12-22, part | no licence seen; ideas only | Large gain over human teams, by novelty | ours | measured |
| S30 | [Multi-agent teams hold experts back](https://arxiv.org/html/2602.01011v3) | Pappu and others, 2026-02-09 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Gap to the best member; compromise, size, giving way | ours | measured |
| S31 | [Collective reasoning under distributed information](https://arxiv.org/html/2505.11556v3) | Li, Naito, Shirado, 2026-02 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Split against complete information | ours | measured |
| S32 | [Findings of ACL 2026, paper 1894](https://aclanthology.org/2026.findings-acl.1894.pdf) | not readable to us, 2026 | 2026-12-22, search result | not checked; ideas only | Variety of ideas at matched volume (unconfirmed) | ours | measured |
| S33 | [Meta-analysis of information sharing in teams](https://atlas.northwestern.edu/papers/information.pdf) | not readable to us, undated | 2026-12-22, search result | not checked; ideas only | 72 studies; sharing helps, mixed groups share less (unconfirmed) | ours | measured |
| S34 | [Hidden-profile meta-analysis](https://journals.sagepub.com/doi/10.1177/1088868311417243) | not read, 2011 | 2026-12-22, refused | the page answered 403 | nothing | none | none |
