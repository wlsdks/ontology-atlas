---
title: A way of working made for agents, not copied from people
doc_type: research
status: current
area: process
date: 2026-12-22
---

# A way of working made for agents, not copied from people

**Question.** Which ways of working together are measured to make groups of
people better than their best member, which human limit does each work around,
and what should a team of LLM agents do instead?

**Answer.** Few human practices are shown to beat the best member; the clearest
is three or more people on problems whose answer can be checked (S1). The rest
mostly repair waiting for a turn, status, fatigue and forgetting. Agents lack
the first and the third, share the pull towards the majority, and add one limit
of their own: copies of a model make the same mistakes. So an agent protocol
should not hold meetings. It should give agents different sources, show who
holds what, keep the record open, take verdicts before anyone sees another's,
and settle by running.

This continues [which form of agent use fits which
work](2026-12-22-which-form-of-agent-use-fits-which-work.md), which covers when
to use a team at all. Its answer stands as the entry condition: begin with one
agent, and add another only for sources, time or a check the first cannot give.

We read pages through a fetching tool's summary, many as abstracts only.
`citation-checker` read the claims against their links on 2026-12-22. No source
tests a planner, designer, writer and engineers on one product. A claim marked
"unconfirmed" rests on a search result or on a page that check could not open.

## People: what works, and what it repairs

The last three columns are our reading. The rows on writing ideas alone, the
devil's advocate and Delphi rest only on unconfirmed sources for what happens in
people.

| Practice | Evidence | Human limit | In agents? | For agents |
|---|---|---|---|---|
| Three or more on a checkable problem | 760 students: groups of 3 to 5 beat the best of as many individuals; pairs did not (S1) | One person misses errors | Yes, but copies miss the same ones | Keep the checkable answer |
| Write ideas alone, then pool | Talking groups produce fewer and worse ideas than the same people alone (S2, unconfirmed); waiting for a turn causes most of it (S3, unconfirmed) | One voice at a time; fear of judgement | Waiting: no. Conformity: yes | Keep the lone draft, drop the meeting |
| Pool what only one member knows | 65 studies: groups with split facts were about eight times less likely to find the answer (S4, unconfirmed) | People repeat what all know | Yes, and it grows with the number of agents (S20) | Change: publish holdings |
| Devil's advocate | One study of it, title only, finding not read (S5); real dissent beat three forms of the played role (S6, unconfirmed) | Wish for harmony | Yes | Change: a real difference in source or model |
| Delphi | More accurate than meetings in 5 studies, less in 1, level in 2 (S7, unconfirmed) | Status, ego | Majority pull instead of rank | Keep the private first round, drop the later ones |
| Knowing who knows what | 44 laboratory studies: r = 0.44, and 0.38 to 0.39 where not self-reported (S8) | No one can hold it all | Differs by context, not by title | Change: a written index |
| Handoff protocol, I-PASS | Errors fell 23 %, before against after, no added time (S9); a later stepped trial in six units saw no change in harm (S10, unconfirmed) | Fatigue, memory | No fatigue; a hard loss at each new context | Change: short state plus addresses |
| Checklist | 101 hospitals: no outcome improved after it became mandatory (S11); an early eight-hospital study saw deaths fall from 1.5 to 0.8 % (S12, unconfirmed) | Forgetting, haste | Omission: probably; we found no clean test | Change: a program runs it |
| Crew resource management | Large change in behaviour, d = 1.25 (S13, unconfirmed); better patient outcomes not shown (S14) | Juniors stay silent | No rank, but deference | Drop the training, keep the right to stop |
| Pair work | Small gain in quality, medium extra effort (S15, unconfirmed) | Attention | Two copies share blind spots | Drop |
| After-action review | About 25 % better, d = 0.67 (S16, unconfirmed); best with an objective record (S17) | Biased memory | Worse: nothing survives a session unless written | Change: from the log; keep a lesson only after a test |
| Forecasting tournaments | Training, teams and grouping the best forecasters raised accuracy (S18); teams were more accurate than independent forecasters (S19; no size given on the page) | Overconfidence, noise | Noise yes, independence no | Change: separate estimates from separate sources |
| Red team | Two searches found no controlled study | Loyalty to the plan | Yes | Keep only where it runs an attack |

**Collective intelligence is disputed, on unconfirmed figures.** Over 22 studies
and 1,356 groups, one factor explained 44 % of the variance in task scores; how
the group worked mattered most, then members' skill, and make-up much less (S21,
unconfirmed). Three other studies of 312 people put about 80 % of the difference
between groups down to members' own intelligence and found no support for turn
taking (S22, unconfirmed). With neither side confirmed, it is no basis for a
protocol.

## What is different about agents

- **Shared errors.** On one benchmark, two models that were both wrong gave the
  same wrong answer 60 % of the time; more so with one maker, one architecture
  or higher accuracy (S23).
- **Giving way without being persuaded.** One round of debate among seven judges
  took unanimity from 39.5 to 95.2 % with accuracy almost unchanged; by the
  third round every wrong decision was unanimous (S24).
- **Copying upstream mistakes.** A wrong message changed up to 32 % of answers
  the receiver would have had right, and 94 % of the audited cases copied that
  exact wrong answer. Messages often helped where the receiver was wrong (S25).
- **Bending to a description.** Calling a change free of bugs cut the share of
  vulnerable code found by 17 points for Claude Sonnet 4.5; for Opus 4.5 the 5
  points were not significant (S26).
- **A cut, not a fade.** People tire over a shift. An agent loses everything at
  a new context unless it is on disk, and can read the whole record again.

## The protocol: six rules, by expected effect

The order is our judgement for a team on one product.

**1. Hold different sources, and publish who holds what before deciding.** Each
agent publishes what it holds before the discussion, then sends the facts
another agent lacks. On tasks with split facts this took accuracy from 30.0 to
93.8 % and from 20.7 to 96.6 % on two models, with fewer tokens; on real web
documents from 41.4 to 89.0 %, against 79.1 % for sharing everything, at 63.8k
tokens against 55.2k for the default and 100.9k for sharing everything (S20). In
forecasting, partly private evidence beat identical evidence (error 0.1575
against 0.1650), while the discussion itself added no significant gain (S27).
Two differing agents matched sixteen alike (S28). *Strength: strong on built
tasks, no Claude model tested. Where one agent can read it all, that is
simpler.*

**2. Settle by running, and take the second look from another model or tool.**
On 30 artifacts, one fresh copy plus one other model caught 56.7 % of planted
errors, two copies 42.7 % (S29); the study cannot separate difference from
ability. On 120 computer tasks a programmed check agreed with people 113 times,
a model judge 95 (S30, unconfirmed). *Strength: medium.*

**3. Verdict first, then exposure, one pass.** A reviewer gets the work, the
requirement and no opinion, and writes its verdict before reading another (S24,
S25). Question rounds between reviewer and author lowered the score from 0.376
to 0.303, with 62 % more false alarms (S31). Hiding the description from Claude
Code undid 12 of 17 crafted deceptions, and also telling it to ignore commit
text 16 (S26). Share evidence, not conclusions: 100 of 100 groups right against
86 of 98 on one older model, no difference on Claude Sonnet 4.6 (S32).
*Strength: medium to strong against debate; weak for a fresh reviewer as such:
28.6 against 27.1 for the same session, not significant (S33).*

**4. Hand over a short state plus addresses into an untouched record.** Fields:
goal, settled, open, limits on use, and an address for each claim. Within one
agent's own steps, keeping evidence addressable took solved tasks from 80.0 to
86.9 % at the same tokens (S34). In a chain of eight agents on small synthetic
worlds, 300-character notes lost 19 to 48 % of what memory had gained. For the
two strongest of six models, letting the writer read the full record won back 44
to 83 % of the loss, and a 1,500-character note did about as well (S35). Limits
get their own field because summaries keep facts and drop the rules on using
them (S36). *Strength: medium; the first test was not between agents, and a
preregistered test found no stable gain from rereading the request (S47).*

**5. Put promises where a program checks them.** Interfaces and findings are
records in the repository, each with a scope and, if possible, a command that
proves it; the harness delivers them to whoever opens that code and refuses a
mismatch. Against free messages this raised the pass rate by 28 % (relative) and
cut time by 16.5 % (S37). Against one agent the gain was 10.6 % for 46 % more
tokens, and on Opus 4.8 -1 to +3 points. A shared store alone does not do it:
zero merge failures still left 5 to 10 % conflicts in meaning (S38). *Strength:
medium, one study.*

**6. Restart from the record instead of stretching a session.** Fresh sessions
were ahead of a resumed one in the first hour in six of six comparisons, but
most final scores ended close (S39). *Strength: weak.*

**What A2A and MCP give.** MCP connects an agent to tools and context, and
leaves to the application how that context is managed (S40). A2A connects agents
to each other for shared tasks; its comparison page says nothing about
correctness or shared meaning (S41). A survey finds little support for shared
meaning in most such protocols (S42, unconfirmed). They are transport. None of
the six rules comes with them.

## Two popular ideas the evidence speaks against

**Debate until agreement.** Beyond S24, teams of ten small-model agents used 2.1
to 3.4 times the tokens of checking alone, for equal or lower accuracy, and a
plurality vote threw away right answers already in the pool (S43). In an audit
of nine studies, the team's advantage became a mean of -0.042 against repeated
sampling or a matched budget (S44). Against us: in one setting a different,
honest peer cut harmful changes of mind from 89 to 35 % (S45), and discussion
gives more when agents are told not to withhold dissent (S46). Difference helps;
agreement as the goal does not.

**A better message format fixes handoffs.** In over 8,000 runs on nine models,
no effect of structured records, visibility or rereading held across task sets
(S47). A structured ledger scored no better than a plain note (S35). Over six
hops a strong model lost almost nothing in any format, and passed planted errors
on faithfully (S48). What the receiver can reach matters more than syntax. S37
gains because a program checks the record, on our reading.

## What is unknown, and the cheapest test

Two runs of one setup differed by about 7 points in S39, more than many gains
here. Every test needs three runs an arm and equal tokens.

| Id | Unknown | Cheapest test | Drop the rule if |
|---|---|---|---|
| P1 | Rule 4 against resuming or forking; we found no measured comparison | Stop five finished tasks halfway. Continue by resume, by prose summary, by state plus addresses. Count checks passed and tokens | The summary does as well |
| P2 | Rule 1 on product decisions | Five past decisions with known facts, split over three agents: free chat, published holdings, and one agent with everything | One agent does as well |
| P3 | Rule 2 when every agent is a Claude model | Ten old faults: two copies, two Claude tiers, one copy that runs the app | Two copies catch as much |
| P4 | Rule 3 on our reviews | Ten old changes, half with faults: reviewer with and without the author's report | Same catches and false alarms |
| P5 | Whether a receiver should restate a handoff, as in I-PASS | Add a one-line restatement to P1 and count wrong starts | No wrong start is caught |

P1 comes first: every other rule passes through a handoff. Also unknown is
whether any of this holds for design and copy, where nothing can be run. One
study found that the same kind of shared context raised the variety of designs
up to twentyfold on some tasks and cut it by up to 46 % on others (S49).

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Three-person groups best for problem-solving](https://www.bps.org.uk/research-digest/three-person-groups-best-problem-solving) | Christian Jarrett, on Laughlin and others, 2006-05-22 | 2026-12-22, part | no licence seen; ideas only | Groups of three to five beat the best individual, pairs do not | ours | measured |
| S2 | [Productivity loss in brainstorming groups](https://informahealthcare.com/doi/full/10.1207/s15324834basp1201_1) | Mullen, Johnson, Salas, 1991 | 2026-12-22, search result | not checked; ideas only | Interacting groups below nominal groups | ours | measured |
| S3 | [Toward the solution of a riddle](https://homepages.se.edu/cvonbergen/files/2013/01/Productivity-Loss-In-Brainstorming_Toward-the-Solution-of-a-Riddle.pdf) | Diehl, Stroebe, 1987 | 2026-12-22, search result | not checked; ideas only | Blocking explains most of the loss | ours | measured |
| S4 | [Twenty-five years of hidden profiles](https://kar.kent.ac.uk/id/document/3255440) | authors not read, 2011 | 2026-12-22, search result | not checked; the file did not open as text | 65 studies, eight times less likely | ours | measured |
| S5 | [Effects of devil's advocacy and dialectical inquiry](https://ideas.repec.org/a/eee/jobhdp/v47y1990i1p161-176.html) | Charles Schwenk, 1990 | 2026-12-22, search result | not checked; ideas only | nothing; title only, finding not read | none | none |
| S6 | [Devil's advocate versus authentic dissent](https://zendy.io/title/10.1002/ejsp.58) | Nemeth and others, 2001 | 2026-12-22, search result | not checked; ideas only | Real dissent beats the played role | ours | measured |
| S7 | [The Delphi technique as a forecasting tool](https://bibsonomy.org/bibtex/26bb92bf529dc652f711cf1c833dd947c/yish) | Rowe, Wright, 1999 | 2026-12-22, search result | not checked; ideas only | Study counts against meetings | ours | measured |
| S8 | [Measurement matters: transactive memory systems](https://scholarworks.sjsu.edu/faculty_rsca/6943) | Fausett and others, 2026-04-27 | 2026-12-22, part | no licence seen; ideas only | r = 0.44; lower when observed | ours | measured |
| S9 | [Safer patient handoffs](https://hms.harvard.edu/news/safer-patient-handoffs) | Nancy Fliesler, 2014-11-18 | 2026-12-22, part | no licence seen; ideas only | Errors -23 %, no added time | ours | measured |
| S10 | [I-PASS in six intensive care units](https://qualitysafety.bmj.com/content/30/10/782.abstract) | authors not read, 2021 | 2026-12-22, search result | the page answered 403; ideas only | No difference in adverse events | ours | measured |
| S11 | [Surgical safety checklists in Ontario](https://psnet.ahrq.gov/issue/introduction-surgical-safety-checklists-ontario-canada) | PSNet, on Urbach and others, 2014 | 2026-12-22, part | no licence seen; ideas only | No outcome improved, 101 hospitals | ours | measured |
| S12 | [Surgical checklists do little to reduce risk of dying](https://amp.cbc.ca/news/health/surgical-checklists-do-little-to-reduce-risk-of-dying-study-says-1.2569530) | CBC, 2014 | 2026-12-22, search result | not checked; ideas only | Early study, 1.5 to 0.8 % | ours | measured |
| S13 | [Crew resource management in acute care, record](https://research.universityofgalway.ie/en/publications/a-meta-analysis-of-the-effectiveness-of-crew-resource-management--19/) | O'Dea, O'Connor, Keogh, 2014 | 2026-12-22, search result | not checked; ideas only | Behaviour d = 1.25 | ours | measured |
| S14 | [Crew resource management in acute care, summary](https://psnet.ahrq.gov/issue/meta-analysis-effectiveness-crew-resource-management-training-acute-care-domains) | PSNet, 2014 | 2026-12-22, part | no licence seen; ideas only | Clinical outcomes not shown | ours | measured |
| S15 | [The effectiveness of pair programming](https://ebse.webspace.durham.ac.uk/ebse-bibliography/the-effectiveness-of-pair-programming-a-meta-analysis/) | Hannay and others, 2009 | 2026-12-22, search result | not checked; ideas only | Small quality gain, more effort | ours | measured |
| S16 | [Do team and individual debriefs enhance performance?](https://pubmed.ncbi.nlm.nih.gov/23516804/) | Tannenbaum, Cerasoli, 2013 | 2026-12-22, search result | page asked for cookies; ideas only | About 25 %, d = 0.67 | ours | measured |
| S17 | [After-action reviews](https://qic-wd.org/node/596) | QIC-WD, on Keiser and Arthur, undated | 2026-12-22, part | no licence seen; ideas only | Objective records help | ours | asserted |
| S18 | [Psychological strategies for winning a forecasting tournament](https://eld.bl.uk/catalog/100058271954_0x000001) | Mellers and others, 2014-05 | 2026-12-22, part | catalogue text CC BY; ideas only | Training, teaming, tracking | ours | measured |
| S19 | [Predicting uncertain events on a global scale](https://www.psychologicalscience.org/publications/observer/obsonline/predicting-uncertain-events-on-a-global-scale.html) | Association for Psychological Science, undated | 2026-12-22, part | not checked; ideas only | Teams beat independent forecasters; no size on the page | ours | measured |
| S20 | [More agents, more echo](https://arxiv.org/html/2612.24280) | Enhao Huang and others, 2026-12-15 | 2026-12-22, part | CC BY 4.0 | Published holdings; accuracy by arm | ours | measured |
| S21 | [Quantifying collective intelligence in human groups](https://pmc.ncbi.nlm.nih.gov/articles/PMC8166150) | Riedl, Kim, Gupta, Malone, Woolley, 2021 | 2026-12-22, part | PNAS licence; ideas only | 22 studies, 44 %, process first | ours | measured |
| S22 | [Do groups of smart people perform better?](https://blogs.lse.ac.uk/businessreview/?p=11409) | LSE Business Review, on Bates and Gupta, 2017 | 2026-12-22, search result | not checked; ideas only | About 80 % from individual intelligence | ours | measured |
| S23 | [Correlated errors in large language models](https://proceedings.mlr.press/v267/kim25e.html) | Kim, Garg, Peng, Garg, 2025 | 2026-12-22, part | no licence seen; ideas only | 60 % same answer when both wrong | ours | measured |
| S24 | [Unanimity without persuasion](https://arxiv.org/abs/2609.26145) | Yang Shu, 2026-08-10 | 2026-12-22, part | licence not seen; ideas only | Unanimity after one round | ours | measured |
| S25 | [When upstream messages override correct answers](https://arxiv.org/abs/2609.36855) | Yaxin Gong and others, 2026-09-29 | 2026-12-22, part | licence not seen; ideas only | Up to 32 % changed, 94 % copied | ours | measured |
| S26 | [Contextual bias in LLM-assisted security code review](https://arxiv.org/html/2603.18740v2) | Mitropoulos and others, 2026-04-23 | 2026-12-22, part | CC BY-SA 4.0; ideas only | Framing effect by model; hiding the description | ours | measured |
| S27 | [Diverse evidence, better forecasts](https://arxiv.org/html/2607.01661) | Yuante Li and others, 2026-12-02 | 2026-12-22, part | CC BY 4.0 | Private against identical evidence | ours | measured |
| S28 | [Understanding agent scaling via diversity](https://arxiv.org/abs/2602.03794) | Yingxuan Yang and others, 2026-02-03 | 2026-12-22, part | licence not seen; ideas only | Two different agents against sixteen alike | ours | measured |
| S29 | [When does a second model help?](https://arxiv.org/abs/2610.01471) | Tae-Eun Song, 2026-10-01 | 2026-12-22, part | licence not seen; ideas only | 56.7 against 42.7 % of planted errors | ours | measured |
| S30 | [OpenComputer](https://arxiv.org/pdf/2605.19769) | authors not read, 2026-05 | 2026-12-22, search result | not checked; ideas only | Programmed check 113, judge 95 of 120 | ours | measured |
| S31 | [More rounds, more noise](https://arxiv.org/abs/2603.16244) | Tae-Eun Song, 2026-03-17 | 2026-12-22, part | CC BY 4.0 | One pass beats question rounds | ours | measured |
| S32 | [Sharing evidence or conclusions](https://academic.oup.com/pnasnexus/article-lookup/doi/10.1093/pnasnexus/pgag440) | Eric Gladstone, 2026-12 | 2026-12-22, part | CC BY 4.0 | 100 of 100 against 86 of 98 | ours | measured |
| S33 | [Cross-context review](https://arxiv.org/abs/2603.12123) | Tae-Eun Song, 2026-10-01 | 2026-12-22, part | CC BY 4.0 | Fresh against same session, not significant | ours | measured |
| S34 | [Semantic context handoff with on-demand evidence](https://arxiv.org/html/2611.24357) | Guolong Zheng and others, 2026-11-18 | 2026-12-22, part | CC BY 4.0 | 80.0 to 86.9 % at equal tokens | ours | measured |
| S35 | [Agents cannot hand over what they have not yet understood](https://arxiv.org/html/2611.18642) | Yibo Liu, 2026-10-14 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Loss in notes; length; reading the record | ours | measured |
| S36 | [Facts without rules](https://arxiv.org/abs/2608.29028) | Yian Wang and others, 2026-08-29 | 2026-12-22, part | licence not seen; ideas only | Summaries drop limits on use | ours | measured |
| S37 | [Artifact-exclusive communication protocol](https://arxiv.org/html/2610.06481) | Jiaqi Xue and others, 2026-10-05 | 2026-12-22, part | CC BY 4.0 | Checked records against free messages and one agent | ours | measured |
| S38 | [CodeCRDT](https://arxiv.org/abs/2510.18893) | Sergey Pugachev, 2025-10-18 | 2026-12-22, part | licence not seen; ideas only | No merge failures, 5 to 10 % conflicts in meaning | ours | measured |
| S39 | [When are parallel subagents effective for coding?](https://arxiv.org/html/2611.33893) | Zhiheng Lyu and others, 2026-11-25 | 2026-12-22, part | CC BY 4.0 | Fresh against resumed; noise between runs | ours | measured |
| S40 | [MCP architecture overview](https://modelcontextprotocol.io/docs/learn/architecture) | Model Context Protocol project, 2026-07-28 | 2026-12-22, full | no licence seen on the page; ideas only | Scope of the protocol | ours | rule |
| S41 | [A2A and MCP](https://a2a-protocol.org/latest/topics/a2a-and-mcp/) | The Linux Foundation, 2026 | 2026-12-22, part | Apache-2.0 | What each protocol covers | ours | rule |
| S42 | [Survey of agent protocols by layer](https://arxiv.org/html/2604.02369v1) | authors not read, 2026-03 | 2026-12-22, search result | CC BY 4.0 | Little support for shared meaning | ours | asserted |
| S43 | [The cost of consensus](https://arxiv.org/abs/2605.00914) | Blaž Bertalanič and one other, 2026-04-29 | 2026-12-22, part | licence not seen; ideas only | Tokens, conformity, discarded right answers | ours | measured |
| S44 | [PACE: more agents, more samples or more thinking?](https://arxiv.org/abs/2611.17610) | Seyed Mahmoud Sajjadi Mohammadabadi, 2026-11-13 | 2026-12-22, part | licence not seen; ideas only | Advantage at a matched budget | ours | measured |
| S45 | [Heterogeneous LLM debate under adversarial peers](https://arxiv.org/abs/2606.19826) | Prashanti Nilayam and others, 2026-06-18 | 2026-12-22, part | licence not seen; ideas only | Harmful revision 89 to 35 % | ours | measured |
| S46 | [Discussion gains less when dissent is withheld](https://arxiv.org/abs/2609.38324) | Mansuri and others, 2026-09-29 | 2026-12-22, part | licence not seen; ideas only | Telling agents not to withhold helps | ours | measured |
| S47 | [What survives preregistered testing in multi-agent handoffs?](https://arxiv.org/html/2612.04274) | Xiaobo Chen and others, 2026-12-02 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | No stable effect of the interface | ours | measured |
| S48 | [Faithful, not corrective](https://arxiv.org/abs/2607.09678) | Sicheng Zeng, 2026-06-12 | 2026-12-22, part | licence not seen; ideas only | Format hardly matters for a strong model | ours | measured |
| S49 | [When context hurts](https://arxiv.org/abs/2605.04361) | Saranyan Vigraham, 2026-05-05 | 2026-12-22, part | licence not seen; ideas only | Shared context can raise or cut variety | ours | measured |
