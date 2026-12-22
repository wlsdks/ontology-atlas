---
title: How top product planners decide, and what an agent can carry out with evidence
doc_type: research
status: current
area: process
date: 2026-12-22
---

# How top product planners decide, and what an agent can carry out with evidence

**Question.** How do the best planners of software, developer tools above all,
decide what a change should do, and which of their methods can an agent carry
out with evidence rather than imitate in tone?

**Answer.** They treat a change as a bet that will probably miss, look for the
problem in things people really did, and test the riskiest belief before
committing (S1, S3, S5). An agent can do the parts that leave a trace: collect
dated episodes, build a throwaway version, write a forecast and score it, and
list what to remove. It cannot stand in for users or trust its own agreement:
simulated users diverge from real ones (S28), and experts and models agree with
each other far more than with outcomes (S15).

**How far to trust this.** An independent check of all 34 sources on 2026-12-22 found 21 supported, 4 partly
(corrected here) and 9 that did not open (S4, S6, S14, S17, S18, S19, S21, S22,
S27); every claim resting on one of the nine is called unconfirmed. Most were read
as an abstract, through a fetching tool's summary. The
grouping, ranking and agent actions are ours, and none has been tried here.
*Practitioner* below means an account by people who did it. Shaping, appetite,
comparing directions and separate critics are in
[the planner and designer file](2026-12-20-planner-designer-collaboration-for-agent-teams.md).

## 1. The real problem before the solution

| Principle | Rests on, strength | When it fails | What the agent does |
|---|---|---|---|
| 1a. Expect the idea to miss. At one search company under a third of ideas moved the metric they were built for. | S1, stated by the company without its data. S2 gives 60 to 90 % failing, depending on the field. | These are mature products with huge traffic; a young product may have easier wins. | Starts from "this will probably not work" and says what would change that. |
| 1b. Make "do not build" a normal result. Founders taught a hypothesis-testing approach dropped more ideas in four trials with 759 firms. | S3, measured. The first trial, with 116 firms, did not find more early dropouts (S4, unconfirmed). | Dropping more is not proof of dropping the right ones; the abstract gives no performance result. | Returns build, build smaller, test first, or refuse, with the evidence that decided it. |
| 1c. Use the last time it happened, not a wish. Ask for one specific past episode; gather three or four before mapping. | S5, practitioner. Stated prices ran about 21 % above real ones in 77 studies (S6, unconfirmed). | Past episodes say little about a wholly new ability. | Lists dated episodes from issues, transcripts, captures and logs, and writes "no episode found" when there is none. |
| 1d. A request is a lead, not evidence. Requests, tickets and sales calls usually lack the context. | S5, practitioner. | An urgent defect report needs no mapping. | Marks each cited line as episode, request or belief; only episodes support the problem. |
| 1e. Spot a solution in disguise: if only one thing could satisfy the need, ask why until several could. | S5, practitioner. | Can climb to a need too broad to act on. | Writes the need so at least two different solutions fit; otherwise rewrites it. |

## 2. Scope when building is nearly free

| Principle | Rests on, strength | When it fails | What the agent does |
|---|---|---|---|
| 2a. Test the riskiest belief first, not the easiest part. | S5, practitioner. | Useless when the belief is only testable at scale. | Names the belief that would sink the change, and the cheapest check that could show it false. |
| 2b. Build to learn before finishing the document. One product team reshaped interfaces several times after building with them, in ways it says document review would have missed. | S32, practitioner and vendor, no figures. | A prototype can persuade by looking finished and can skip error states. | Asks for or makes a throwaway version on a scratch branch, records what it disproved, then writes the spec. |
| 2c. Budget human attention. Most interviewed users of spec tools read specs in part or left review to other agents; one named attention as the bottleneck. | S8, interviews with 21 people. | A one-way contract deserves a full read. | States how many decisions the reader must make, and puts them first. |
| 2d. Run the draft against the code before handing it over. An agent can list the questions a spec leaves open; one article illustrates it with 15 questions, 12 for product. | S33, opinion: an invented scenario, not a measured team. | Questions about code structure can pull the spec into design. | Has a fresh agent list what it would have to guess; answers the product ones in the spec. |

**What changes in planning (ours).** Fixed time still matters, but the time to
fix is people's reading and deciding time, not build time. An argument about
options can become a comparison of versions. Contracts, data formats and what
users have learned stay expensive to reverse and still need a written decision.

## 3. A spec others can act on without asking

| Principle | Rests on, strength | When it fails | What the agent does |
|---|---|---|---|
| 3a. A spec does not by itself reduce defects. Over 88,052 pull requests, those with a specification artifact had no fewer defects or less rework, and rated quality predicted neither. | S9, measured, observational. | Harder work attracts specs, so an effect could be hidden; spec-driven tools were not tested. | Justifies the spec by the decisions it settles, never by its completeness. |
| 3b. Length has no proven best value. The median repository held specs of 673 words. | S8, measured; it describes practice, not success. | Nothing here says shorter is better. | Treats any length cap as a reading-cost choice, and cuts lines that change no decision. |
| 3c. Keep intent apart from implementation detail. Detail may help agents but makes specs prone to decay; 81.5 % of spec files had one commit. | S8, measured counts; decay itself was reported, not measured. | A builder new to the code may need the detail. | Puts code pointers in one dated section that can be deleted after the build. |
| 3d. Give acceptance examples, not only rules. Test tables helped people understand requirements without significant extra effort. | S12, measured, students, no figures seen. | An example can hide the general rule. | Writes each criterion with real input and expected output, and one that must be refused. |
| 3e. Write the announcement first: press release, questions, experience, manual. | S7, practitioner; no measured effect found. | Good writing can sell a weak idea; the source gives no drop rule. | Writes three plain sentences a user would read; if they need internal words or name no gain, goes back to the problem. |
| 3f. Use a pre-mortem to find reasons, then demand a change. | S13, a thesis: cadet teams made fewer fouls; a second test found no difference in number of reasons, a third found more. | It did not clearly yield more solutions (S13), and may enlarge attribution bias (S14, unconfirmed). | For each failure reason, names what changed in the spec; "watch it" does not count. |
| 3g. Written non-goals. | Unknown: no measured effect found. | Not known. | Keeps them for what a builder might plausibly add. |

## 4. Judging value with few or no users

| Principle | Rests on, strength | When it fails | What the agent does |
|---|---|---|---|
| 4a. Agreement is not evidence. On 330 real tests, 15 experts agreed moderately with each other and about not at all with outcomes; 16 model votes were worth about two. | S15, measured; a vendor preprint. | 44 % of its outcome labels came from non-significant tests, so chance-level scores partly reflect noisy truth. | Never cites a panel's consensus as proof of value. |
| 4b. Forecast first, score later. | Averaged forecasts beat 96 % of single ones (S16, search-listed page only), which conflicts with 4a. No source tested a planning agent scoring itself. | Without a dated check, nobody scores it. | Writes a probability, the observable event, the date and who looks; later adds the result. Reads its past scores before the next forecast. |
| 4c. One walkthrough finds some problems and settles nothing. Pairs of evaluators agreed on 5 to 65 % of problems. | S17, measured review, unconfirmed. | Finds confusion, not whether anyone wants the change. | Uses two independent walks, merges the findings, and labels them usability only. |
| 4d. Simulated users can widen questions, not answer them. They diverged from 2,073 real people over 29 preference tests, with shallow, overpraising reasons. | S28, measured. Synthetic answers also used about a dozen labels where people used over 50 (S30). | Agents built from real interviews match the spread of answers, not the person (S29). | Labels them simulated; uses them to find unclear words, never for preference, demand or severity. |
| 4e. Using it yourself shows friction early. | S32, practitioner. | The team already knows the words and wants it to work. | Runs the real task end to end and logs each stop; claims no demand from it. |
| 4f. Concierge tests: do the job by hand for one person first. | Unknown: not found in a source read here. | Not known. | Can do the job once on real data and ask whether the result was used. |

## 5. Simplicity and subtraction

| Principle | Rests on, strength | When it fails | What the agent does |
|---|---|---|---|
| 5a. People miss removal unless prompted, more so under load (S18), and a prompt alone may not fix it (S19). | Measured, both unconfirmed. | Removal can break daily users. | Fills a fixed option, "remove or merge something", for every change, with what would be lost. |
| 5b. Features win the choice and lose in use. 66 % chose the model with most features; after use 56 % preferred a simpler one. | S20, measured, two studies, press release. | Experts may use the depth. | Separates "helps it get chosen" from "helps in use" and says which the change serves. |
| 5c. A default decides for most people, but its size is disputed: a strong average over 58 studies (S21) against no nudge effect after correcting for publication bias (S22). | Measured, unconfirmed. S22 covers nudges at large, not defaults alone. | Varies widely by setting. | Specifies the default first, says who it is wrong for, and predicts no size. |

## 6. Agents do the work, people supervise

| Principle | Rests on, strength | When it fails | What the agent does |
|---|---|---|---|
| 6a. An approval people always give protects little. Users accepted 93 % of permission prompts. | S23, measured by the vendor. | A high rate can also mean most requests were fine. | For each prompt asks what share would be refused; if near none, designs undo, a narrower scope or a log. |
| 6b. Design for stepping in, not for signing each step. With experience, automatic approval rose from about 20 % to over 40 % of sessions, and interruptions from 5 % to 9 % of turns. | S24, measured by the vendor. | Irreversible actions still need a stop. | Specifies what is visible while the agent runs, how to stop it and what is undone. |
| 6c. Repetition wears attention out. Acceptance fell 30 % with each extra reminder; repeats mattered, workload did not. | S27, measured in clinics, unconfirmed. | Another field; agent work may differ. | Counts how often one person sees the notice in a day, merges repeats, gives each a reason to exist. |
| 6d. Person plus AI is not automatically better. The pair did worse on average than the better of the two, with losses in decisions and gains in creating. | S26, measured, over 100 experiments. | The pair gained where the person was stronger. | Says who is better at this judgment; gives people intent and exceptions, checks to machines. |
| 6e. Making people think first cuts overreliance more than explanations do, and people like it least. | S25, measured, 199 people. | Helped more those who enjoy effortful thinking. | Keeps it for rare, costly decisions; does not judge it by liking. |
| 6f. A classifier is not a guarantee: one missed 17 % of 52 real overeager actions. | S23, measured. | Small sample. | Writes the state for "the check missed it" as well as "the check caught it". |

## 7. Advice the evidence does not settle

- **Write first or build first.** S7 starts from documents, S32 from a working
  version. No comparison was found.
- **Full specs.** Models struggle to notice missing information, and interaction
  raised results by up to 74 %, a maximum (S11); yet specs showed no defect
  benefit (S9). Completeness for the builder and quality of the product may be
  different things.
- **Can value be predicted?** S16 says averages predict well, S15 says experts
  are at chance. Their domains, labels and scores differ.
- **Testing hypotheses and performance.** More ideas are dropped (S3); we could
  not confirm a gain in results. Two readings of its finding on strategy changes
  contradicted each other, so it is not used.

## 8. How model-written specs fail, and what catches it

| Failure | Rests on, strength | Check an agent can run |
|---|---|---|
| 8a. Agrees with the requester. Models protected the user's face 45 points more than people did, and known remedies helped little. | S10, measured, 11 models, personal advice rather than specs. | Judges the change without knowing who proposed it; writes the strongest case against before the recommendation. |
| 8b. Untestable criteria. Model-written stories met acceptance quality less often than people's, at any model size, and were less varied. | S31, measured, 10 models. | A fresh agent writes the failing check from each criterion alone; if it cannot, the criterion is rewritten. A judge with clear criteria was reliable there on meaning, which does not cover the criteria themselves. |
| 8c. Does not notice what is missing. | S11, measured. | A separate pass lists guesses; each becomes a stated assumption or the owner's question. |
| 8d. Invented users. | S28, S30, measured on simulations. | Each person, quote and frequency carries a source; a script or reader rejects those without. |
| 8e. Over-specified. 77.6 % of 1,000 sampled documents held implementation detail. | S8, judged by a model; harm not measured. | Tests each line: would the product decision change without it? |
| 8f. Grades itself. The weak point of a gated workflow was the coordinator that ran and judged its own checks. | S34, measured on the authors' nine features. | Another context, or a command, decides pass or fail. |

## What the current planner brief should change

Line numbers are those of `.claude/agents/product-planner.md` on 2026-12-22.

- **Lines 14 and 185** start after the decision and end in "commit". Evidence
  favours a real refusal (1a, 1b).
- **Line 143** accepts the owner's words beside captures; a request is weaker
  evidence than an episode (1d).
- **Lines 166 to 167** size by hurt times frequency. Without observed counts
  that is a forecast and should say so (4a, 4b).
- **Line 228** offers a confirmation or an undo as equals. Undo is better
  supported where an action can be reversed (6a, 6b).
- **Lines 236 to 238** accept a probe as the answer to a risk; a changed design
  is stronger (3f).
- **Lines 240 to 242** cap questions at one; guesses must then be listed (8c).
- **Lines 28 and 178** praise removal but require no removal option (5a).
- **Missing:** a scored forecast, episode labels, a prototype step, an
  independent guess list, and a limit on simulated users.
- **Untested, not contradicted:** the 250-line and eight-criteria caps, five
  whys, the third-repeat rule, and ideas coming mostly from existing parts.

## What stays unproven

- Whether any of this improves our specs. Replaying past changes with and
  without the new steps, judged blind against what later happened, would tell.
- Whether a planning agent's forecasts are calibrated; only scored ones tell.
- The nine sources that did not open; a person opening them would settle those claims.
- Refused: cepr.org, core.ac.uk, nber.org, scholars.mssm.edu, forskning.ruc.dk,
  pmc.ncbi.nlm.nih.gov (CAPTCHA) and nature.com (authorisation page). No book
  was read, and none is cited.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Large scale experimentation at Bing](https://blogs.bing.com/search-quality-insights/2013/08/08/large-scale-experimentation-at-bing) | Ronny Kohavi, foreword Harry Shum, 2013-08-08 | 2026-12-22, part | no licence seen; ideas only | Under a third of ideas move their metric | ours | asserted |
| S2 | [Online controlled experiments, slides](https://ai.stanford.edu/%7Eronnyk/2012-09ACMRecSysNR.pdf) | Ronny Kohavi, 2012-09 | 2026-12-22, search result | not checked; ideas only | 60 to 90 % of ideas fail their metric | ours | asserted |
| S3 | [A scientific approach, large-scale replication](https://econpapers.repec.org/RePEc:bla:stratm:v:45:y:2024:i:6:p:1209-1237) | Arnaldo Camuffo and others, 2024 | 2026-12-22, part | said to be CC BY, not checked | 759 firms; more ideas terminated | ours | measured |
| S4 | [A scientific approach, first trial](https://pubsonline.informs.org/doi/references/10.1287/mnsc.2018.3249) | Arnaldo Camuffo and others, 2020 | 2026-12-22, search result | not checked; ideas only | 116 firms; no more early dropouts | ours | measured |
| S5 | [Opportunity solution trees](https://www.producttalk.org/opportunity-solution-trees/) | Teresa Torres, 2023-12-06 | 2026-12-22, part | no licence seen; ideas only | Past episodes, disguised solutions, riskiest assumptions | ours | asserted |
| S6 | [Measuring willingness to pay](https://research.rug.nl/en/publications/accurately-measuring-willingness-to-pay-for-consumer-goods-a-meta/) | Schmidt and Bijmolt, 2019 | 2026-12-22, search result | not checked; ideas only | Stated price about 21 % above real | ours | measured |
| S7 | [Working backwards](https://www.allthingsdistributed.com/2006/11/working_backwards.html) | Werner Vogels, 2006-11-01 | 2026-12-22, part | no licence seen; ideas only | Four customer documents before building | ours | asserted |
| S8 | [Spec-driven development as prescribed and as practiced](https://arxiv.org/abs/2608.25202) | Shyam Agarwal and others, 2026-11-16 | 2026-12-22, part | CC BY 4.0 | Spec size, commits, detail, partial reading | ours | measured |
| S9 | [Specification artifacts do not reduce defects](https://drops.dagstuhl.de/entities/document/10.4230/LIPIcs.ESEM.2026.84) | Brenn Hill, 2026-10-05 | 2026-12-22, part | CC BY 4.0 | No fewer defects or rework; quality predicts neither | ours | measured |
| S10 | [ELEPHANT](https://arxiv.org/abs/2505.13995) | Myra Cheng and others, 2025-09-29 | 2026-12-22, part | CC BY 4.0 | Models protect the user's face; remedies limited | ours | measured |
| S11 | [Ambig-SWE](https://arxiv.org/abs/2502.13069) | Sanidhya Vijayvargiya and others, 2026-02-21 | 2026-12-22, part | CC BY 4.0 | Models miss gaps; asking helps by up to 74 % | ours | measured |
| S12 | [Acceptance tests for clarifying requirements](https://profs.scienze.univr.it/ceccato/papers/2009/ist2009.html) | Filippo Ricca and others, 2009 | 2026-12-22, part | no licence seen; ideas only | Test tables aid understanding | ours | measured |
| S13 | [Evaluation of the premortem](https://digitalcommons.mtu.edu/etdr/374) | Madeline Peabody, 2017 | 2026-12-22, part | no licence seen; ideas only | Fewer fouls; mixed on reasons | ours | measured |
| S14 | [Premortem and self-serving bias, poster](https://dlab.sauder.ubc.ca/sjdm/presentations/2021-Poster-Gandhi-Linnea-debiasing-premortem-selfserving~.pdf) | Linnea Gandhi and others, 2021 | 2026-12-22, search result | not checked; ideas only | Enlarges attribution bias | ours | measured |
| S15 | [The judge knows when it knows](https://arxiv.org/abs/2608.07517) | Tyler Dooskin and company staff, 2026-07-02 | 2026-12-22, part | CC BY 4.0 | Consensus does not track outcomes | ours | measured |
| S16 | [Predicting experimental results](https://ideas.repec.org/a/ucp/jpolec/doi10.1086-699976.html) | DellaVigna and Pope, 2018 | 2026-12-22, search result | not checked; ideas only | Average forecast beats 96 % of individuals | ours | measured |
| S17 | [The evaluator effect](https://forskning.ruc.dk/da/publications/the-evaluator-effect-a-chilling-fact-about-usability-evaluation-m/) | Hertzum and Jacobsen, undated | 2026-12-22, search result | not checked; ideas only | Evaluators agree on 5 to 65 % | ours | measured |
| S18 | [People systematically overlook subtractive changes](https://www.nature.com/articles/s41586-021-03380-y) | Adams and others, 2021 | 2026-12-22, search result | not checked; ideas only | Removal missed without a cue or under load | ours | measured |
| S19 | [Subtractive changes by age, culture and task](https://www.nature.com/articles/s41598-024-51549-y) | Juvrud, Myers and Nyström, 2024 | 2026-12-22, search result | not checked; ideas only | Adults still added when cued | ours | measured |
| S20 | [Feature fatigue, press release](https://www.rhsmith.umd.edu/news/feature-fatigue-research-proves-simpler-products-are-better-manufacturers-advised-lose-extra) | University of Maryland, 2006-04-17 | 2026-12-22, search result | not checked; ideas only | 66 % chose most features; 56 % later preferred simpler | ours | measured |
| S21 | [When and why defaults influence decisions](https://business.columbia.edu/faculty/research/when-and-why-defaults-influence-decisions-meta-analysis-default-effects) | Jachimowicz and others, 2019 | 2026-12-22, search result | not checked; ideas only | Strong, variable default effect over 58 studies | ours | measured |
| S22 | [No evidence for nudging after adjusting for publication bias](https://pmc.ncbi.nlm.nih.gov/articles/PMC9351501) | Maier and others, 2022 | 2026-12-22, search result | not checked; ideas only | Nudge effect vanishes after correction | ours | measured |
| S23 | [Claude Code auto mode](https://anthropic.com/engineering/claude-code-auto-mode) | John Hughes, 2026-03-25 | 2026-12-22, part | no licence seen; ideas only | 93 % of prompts accepted; 17 % missed | ours | measured |
| S24 | [Measuring AI agent autonomy in practice](https://www.anthropic.com/research/measuring-agent-autonomy) | Miles McCain and others, 2026-02-18 | 2026-12-22, part | no licence seen; ideas only | More automatic approval and more interruption with experience | ours | measured |
| S25 | [To trust or to think](https://arxiv.org/abs/2102.09692) | Zana Buçinca and others, 2021-02-19 | 2026-12-22, part | CC BY 4.0 | Thinking first cuts overreliance; liked least | ours | measured |
| S26 | [When combinations of humans and AI are useful](https://arxiv.org/abs/2405.06087) | Vaccaro, Almaatouq and Malone, 2024-10-29 | 2026-12-22, part | CC BY 4.0 | Losses in decisions, gains in creation | ours | measured |
| S27 | [Repeated alerts and alert fatigue](https://scholars.mssm.edu/en/publications/effects-of-workload-work-complexity-and-repeated-alerts-on-alert--2/) | Ancker and others, 2017 | 2026-12-22, search result | not checked; ideas only | 30 % drop per extra reminder | ours | measured |
| S28 | [Distorted perspectives of simulated preferences](https://arxiv.org/abs/2605.18311) | Kuric, Demcak and Krajcovic, 2026-05-18 | 2026-12-22, part | CC BY 4.0 | Simulated preferences diverge from real ones | ours | measured |
| S29 | [Interview-informed generative agents](https://arxiv.org/abs/2603.29890) | Wang and Siu, 2026-03-10 | 2026-12-22, part | CC BY-NC-SA 4.0 | Right spread of answers, wrong person | ours | measured |
| S30 | [Synthetic users vs human respondents](https://www.nngroup.com/articles/synthetic-users-vs-human-respondents/) | Rachel Banawa, 2026-10-16 | 2026-12-22, part | all rights reserved; ideas only | Same top answer, far less variety | ours | measured |
| S31 | [Can LLMs generate user stories?](https://arxiv.org/abs/2507.15157) | Giovanni Quattrocchi and others, 2025-07-20 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Weaker acceptance quality, less variety | ours | measured |
| S32 | [Product development in the agentic era](https://claude.com/resources/articles/product-management-on-the-ai-exponential) | Jess Yan, 2026-04-29 | 2026-12-22, part | no licence seen; ideas only | Prototype changed the design; no figures | ours | asserted |
| S33 | [Product meets engineering in the AI era](https://www.techempower.com/blog/2026/03/13/product-meets-engineering-in-the-ai-era/) | TechEmpower, 2026-03-13 | 2026-12-22, search result | not checked; ideas only | 15 agent questions, 12 for product | ours | asserted |
| S34 | [A gated spec-driven workflow](https://arxiv.org/abs/2611.05094) | Abdo and Brom, 2026-11-03 | 2026-12-22, part | CC BY 4.0 | Self-judging coordinator is the weak point | ours | measured |
