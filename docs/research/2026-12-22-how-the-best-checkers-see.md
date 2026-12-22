---
title: How the best testers, inspectors, auditors, researchers and checkers see, and what an agent can copy
doc_type: research
status: current
area: harness
date: 2026-12-22
---

# How the best testers, inspectors, auditors, researchers and checkers see, and what an agent can copy

**Question.** In five jobs, what do the very best do and notice that good
practitioners do not, and which of it leaves a result someone else can check?
The jobs are breaking a built feature, inspecting an app by using it, auditing a
large code base, answering a question from public sources, and checking whether a
citation supports a claim.

**Answer.** One habit with measured support is to state what should be there
before acting (S1, S5); marking gaps also helps models (S2). Other practices
keep finding apart from judging, and record what was thrown out (S3, S8, S13).
Others look several times without sight of the earlier looks, because one look
finds roughly a third to a half (S9, S10).

**How far to trust this.** No source we opened compares the top one in a
thousand with the merely good, so "the best" here means the condition that did
better in a study, or a named practitioner's own account. Most sources were read
in part, through a fetching tool's summary; `citation-checker` then read the
claims against their links on 2026-12-22. Claims resting on a search result, or
on a page that was refused or could not be opened, are called unconfirmed.
Studies of agents mostly test their authors' own tool. The agent steps are ours,
and none has been tried here. *Agents* marks a measurement on language models,
*people* one on humans only.

## 1. Breaking a built feature

| Practice | Rests on, strength | When it fails | What the agent leaves |
|---|---|---|---|
| 1a. **Seeing.** Write the state that must hold before and after each action, including what must carry over from earlier screens, then act. | Agents. A tester built this way found 96 % of planted faults with 96 % precision; the best other agent had 69 % and 26 % (S1). Taking written expectations away cut another tester's accuracy on three apps from 52, 66 and 58 % to 22, 42 and 32 % (S5). | Faults were planted, in the authors' own test; parts were not tested apart. | A row per action: expected, seen, and what is missing. Written before the press. |
| 1b. Note anything odd without explaining it; decide later whether the product or the tester erred. | Agents. Without this they walk around a defect as if it were an obstacle, or blame their own click for a product fault. The whole framework, of which this is one part, raised recall over three runs from 27 to 48 % on the same model (S3). | No part was tested alone, so the share due to this one is unknown. Pages still loading were reported as broken. | A log of oddities, each closed as product, own tool or undecided, with the rerun that decided it. |
| 1c. Count the tries that could fail. | People, professionals included: about four tests that show it works for each that challenges it (S4). Agents also stayed with ordinary inputs (S5). | No target ratio has been tested. | Each try marked as confirming or challenging, with both totals. |
| 1d. Follow a failure to its worst form, then retry it with plainer values. | Practitioner account, no measurement (S6). | Costs time on a fault already worth fixing. | For each finding: the worst result reached and the mildest input that still fails. |

## 2. Inspecting an app by using it

| Practice | Rests on, strength | When it fails | What the agent leaves |
|---|---|---|---|
| 2a. **Seeing.** Know that you walk too well. Rate confusion at every screen, with the whole path so far in view, and take the tempting wrong turn. | Agents against 10 people. Models kept closer to the best path; on average they reported 0.5 to 0.6 potential failure points, people 7.5. Rating confusion at each screen did predict where people got stuck (S7). | Two phone apps. Taking the wrong turn on purpose is our addition. | Per screen: the plausible next steps, a confusion grade, and what the wrong one led to. |
| 2b. Record how each candidate was found and why others were thrown out, in terms of what the person would do. | People. The share of predictions that user tests confirmed rose from 31 % to 50 %, then 48 to 63 % (S8). Aimless scanning gave more false reports; systematic search did nearly as well as playing out a goal. | Student groups, one site, compared with an earlier study rather than at random. | A rejected list beside the findings. An empty one is a warning. |
| 2c. Confirm with a different kind of knowledge than the one that found it. | People, observed in the same reports, not tested (S8). | Slow for small faults. | Two fields: found by, confirmed by. They may not be equal. |
| 2d. Use separate inspectors who cannot see each other's lists. | People. Each of 19 professionals reported about a third of what the group did, and 40 to 50 % of the serious problems (S9). | Severity still differs, since 24 to 30 % of shared problems were critical to one and minor to another (S9). | One list per inspector, saved before merging, and the number found by one alone. |

## 3. Auditing a large code base

| Practice | Rests on, strength | When it fails | What the agent leaves |
|---|---|---|---|
| 3a. **Seeing.** Begin with the worst past failures. Ask what would have shown each one early, then look for its relatives in all the code. | One company's account: its security tool was designed this way and found 43 % of severe security bugs (S12). | Past failures say little about a new kind. Many old ones could no longer happen. | A table: past failure, the sign it gave, the search, every place found. |
| 3b. Let a program list what should exist and compare; do not trust reading to show a gap. | Agents. One model scored 97.1 (F1) at spotting unrelated lines inserted into a code change and 35.7 at naming changed lines left out of it; marking the gaps raised its average over three kinds of text from 67 to 83 (S2). | Models of early 2025. Needs a source for the expected list. | The command, the expected list, the difference, and how many were looked at out of how many. |
| 3c. Try to refute each finding before reporting it. | Agents. Taking the validation step out left the 40 true bugs unchanged and raised false ones from 11 to 38 (S13). | Authors' tool; their text gives 31 where the table gives 38. | For each finding, the contradiction looked for and the result. |
| 3d. Tie each finding to a change someone is about to make. | People. The same analysis was almost never acted on as a nightly list and fixed over 70 % of the time when shown on the change under review (S12). A list of risky files changed nothing measurable at another company (S14). | Shown for engineers, not for agents that take a list as work. | For each finding: the next change that touches it, and the first step. |

A correction to a rule we already use: a sample of 20 with no error does not show
that a rule is safe. It still allows an error rate of about 14 % at 95 %
confidence. No error in 60 allows about 5 %, in 300 about 1 % (S17; the arithmetic is ours).

## 4. Answering a question from public sources

| Practice | Rests on, strength | When it fails | What the agent leaves |
|---|---|---|---|
| 4a. **Seeing.** Before searching, name who else would ask this and what each would ask; ask again after the first reading. | Agents. Articles drew on 100 sources with several points of view and 54 without; without follow-up questions, 40 (S18). | Naming askers widened the sources but hardly changed the outline score; the follow-up questions did raise it. Editors saw forced links between facts. | Questions grouped by asker, those added after reading marked, and those left unanswered. |
| 4b. Hold two rival answers and search for what would tell them apart. | Agents. On a hidden-rule puzzle, naming two rival rules or trying the opposite raised success from 42 to 56 % on average (S19). | A puzzle, not the web. The two-rule form hurt three models that answered without reasoning first. | The rival, the fact that would favour it, the search made, and what came back. |
| 4c. Count origins, not pages. | Agents gave several rewordings of one false claim nearly the credit of independent sources; a provenance check before writing cut this substantially (S20). In one medical field a belief grew through citations without new data (S21, unconfirmed). | Shared origin can be hidden. | An origin column in every note: who first measured it. A claim's weight is the number of different origins. |
| 4d. From the best source, follow its references back and its citations forward. | People. In one large review 51 % of 495 sources came this way and 30 % from the planned searches (S22). | One review, on a complex topic. Agents stop too early or pad the list (S23). | For each key source: what it led to, both ways, or none. |

## 5. Checking whether a citation supports a claim

| Practice | Rests on, strength | When it fails | What the agent leaves |
|---|---|---|---|
| 5a. **Seeing.** Before opening the page, write what it must contain if the claim is true: who, how many, under what condition, how strongly shown. Then mark each part. | Agents. One model gave word-for-word quotations for 98 % of its claims, yet they fully supported 37 % (S24). A matching passage hides the missing condition. | Writing the parts first is ours, drawn from S2 and S24. | The parts, each found, weaker or absent. `supported` needs every one. |
| 5b. Name the kind of mismatch. | Agents. Right against wrong was judged well (above 89 of 100); naming the kind reached about 60. Wrong names, claims too broad and partial evidence were hardest, and models quietly correct a near miss (S25). | Mostly machine-learning papers. | One kind: wrong source, not there, opposite, number, too broad, stronger than shown. |
| 5c. Ask whether the page holds the evidence or only repeats it. | A second-hand source used as first-hand is a kind of error in one scheme, whose tool beat plain full-text reading for every model tested, 92 to 99 for one (S26). | Authors' tool. The effect of this step alone is not given. | `own data` or `cites another`, with the name. |
| 5d. Do not split a claim that is already single. | Agents. Splitting helped weak checkers and lowered a stronger one on single claims, by dropping context or changing the meaning (S27). | Long, compound claims may still gain. | The claim kept whole; only its parts are ticked, as in 5a. |

## 6. How many looks, and how different

| Finding | Source |
|---|---|
| One professional sees about a third of what nine or ten see. | S9, people |
| One model caught 34 % of confirmed defects; a second from another maker brought it to 57 %, then gains shrank. 56 % of defects were found by one model only. | S10, agents; one organisation, not peer reviewed, and the total is only what the models found together |
| Five runs of the same model shared only 27 finds; different models shared 36. Merging ten runs of one model more than doubled recall, from 14 to 30 %. | S11, agents. By our arithmetic precision stayed near 17 % |
| Three runs instead of one: recall from 28 to 48 %. Eight samples instead of one: fully right answers from 67 to 86 %. | S3 and S23, agents |
| When two models are both wrong, they give the same wrong answer 60 % of the time on one test. | S28, agents |
| Reading as a user, a tester or a designer made no significant difference to how many defects 30 students found, or to which. | S29, people; other studies disagree |

What we take from this. **To find**, separate runs that cannot see each other are
worth most, and even the same model misses different things each time. A model
from another maker adds more in the one small study we have. A role label is the
weakest way to be different; a different route, input or starting material is a
better bet, though no source here tested that directly. **To judge**, agreement
between related models is weak proof, so the merged list needs a refuter (3c),
not a vote.

**Knowing that you looked in too few ways.** If most findings were seen by one
inspector only, much is still unseen. Estimating how much from the overlap is an
established method, but with too few inspectors it is inaccurate and tends to
guess low (S34, unconfirmed). Use it as a reason to look again, never as a number.

## 7. Famous, and not supported

- **A matrix of competing hypotheses.** In a trial with 50 intelligence analysts,
  those trained in it skipped steps, the evidence on confirmation bias was mixed,
  and it may add inconsistency and error (S31). Two rivals (4b) is the part to keep.
- **Playing devil's advocate, and debate.** Debate between models often failed to
  beat simple single-agent methods while costing more (S30). With people, a real
  dissenter did better than three kinds of assigned one (S33). So a refuter needs
  its own evidence, not a role.
- **Telling the model it is an expert.** No reliable gain in accuracy over six
  models (S32).
- **A quotation as proof** (5a, S24) and **a perspective for each reviewer**
  (S29) are weaker than they look.
- **Hotspots, the files changed most often, as a ranking.** Low-quality files had
  15 times the defects in 39 code bases, measured by the seller of the metric
  (S15). But in 91 open repositories bots made 74 % of the changes at hotspots,
  and documents and settings held over half of them (S16). Remove both first, and
  use the rest as a place to look, not a verdict.

## 8. Good for people, not shown for agents

- **Reading sideways.** Fact checkers leave an unknown site at once to see what
  others say about it, and judged better and faster than historians and students
  (S35, 45 people). We found no test of an agent told to do so.
- **Chartered sessions.** A testing block with a mission, notes, and the time
  spent on and off the mission. The author reports that dropping the debrief
  ruined the notes, and calls the method accountability rather than better testing
  (S36). A list of eleven things a product should agree with helps to argue that
  something is a fault (S37). Neither is measured.

## What the current briefs lack

- **qa-tester:** an expected state written before the act (1a), an oddity log and
  a rule against putting a product fault down to its own click (1b), the two totals (1c). Its "tried to break
  it" list does not say which tries could have failed.
- **usability-inspector:** a rejected list (2b), a confusion grade per screen
  (2a), and inspectors in separate contexts. Its three passes share one memory.
  Planted faults, advised in
  [the study of how people move](2026-12-22-how-people-move-and-what-annoys-them.md),
  never reached the brief.
- **repo-inspector:** past failures as the start (3a), a count of looked at out of
  all (3b), refutation (3c), the next change per finding (3d). Its sample of 20
  needs its error bound beside it.
- **web-researcher:** askers (4a), a named rival (4b), an origin column (4c),
  following references (4d). "Every sub-question has evidence" lets it stop at one
  origin. It also opens a site before reading its terms; see Withdrawn below.
- **citation-checker:** the parts written first (5a), the kind of mismatch (5b),
  own data or repeated (5c), and a rule for compound claims (5d).

## What stays unproven

- Whether any of this improves our agents. Planting known faults, known-bad
  citations and known-good controls, then running each brief before and after the
  change, blind, would tell.
- How the best find the question nobody asked, or pick the hypothesis others
  dismiss. We found accounts, no measurement.
- Whether a different model beats a second run of the same one. S10 is one small
  study; S11 found gains from both.
- Not opened: pubmed.ncbi.nlm.nih.gov, peerj.com,
  researchportal.northumbria.ac.uk, news.stanford.edu, publica.fraunhofer.de,
  pure.ul.ie, ieeexplore.ieee.org, and two papers at pmc.ncbi.nlm.nih.gov
  (CAPTCHA).
- Withdrawn: semgrep.dev. Two posts were opened before its terms, which forbid
  automated reading. Nothing from them is used here. dscout.com was opened and
  dropped because its terms could not be found.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [WebTestPilot](https://arxiv.org/html/2602.11724v1) | Xiwen Teoh and others, 2026-02-12 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | State checks before and after each action | ours | measured |
| S2 | [AbsenceBench](https://arxiv.org/html/2506.11440) | Harvey Yiyun Fu and others, 2025-06-13 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Models miss what is absent; marking gaps helps | ours | measured |
| S3 | [GUITester](https://arxiv.org/html/2601.04500v1) | Yifei Gao and others, 2026-01-08 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Noticing apart from attributing; gain over three runs | ours | measured |
| S4 | [Positive test bias in software testing among professionals](https://iro.uiowa.edu/esploro/outputs/bookChapter/Positive-test-bias-in-software-testing/9984214686402771) | Laura Marie Leventhal and others, 2005-05-28 | 2026-12-22, part | no licence seen; ideas only | Four confirming tests per challenging one | ours | measured |
| S5 | [Automated soap opera testing](https://arxiv.org/html/2412.08581v1) | Yanqi Su and others, 2024-12-11 | 2026-12-22, part | CC BY 4.0 | Accuracy without written expectations; ordinary inputs | ours | measured |
| S6 | [Follow-up testing](https://kaner.com/?p=290) | Cem Kaner, 2013-02-10 | 2026-12-22, part | no licence seen; ideas only | Vary a failure to its worst, then to plainer values | ours | asserted |
| S7 | [Synthetic cognitive walkthrough](https://arxiv.org/html/2512.03568v1) | Ruican Zhong and others, 2025-12-03 | 2026-12-22, part | CC BY 4.0 | Models walk too well; a confusion rating helps | ours | measured |
| S8 | [Extended structured report formats in usability inspection](https://hci.rwth-aachen.de/materials/conferences/CHI2004/2p1433.pdf) | Gilbert Cockton and others, 2004-04 | 2026-12-22, full | rights with the authors; ideas only | Recording discovery and rejection raised valid predictions | ours | measured |
| S9 | [Revisiting the evaluator effect](https://econpapers.repec.org/RePEc:taf:tbitxx:v:33:y:2014:i:2:p:144-162) | Morten Hertzum and others, 2014 | 2026-12-22, part | abstract only, no licence seen; ideas only | A third each; severity disagreement | ours | measured |
| S10 | [A single LLM is an incomplete code reviewer](https://zenodo.org/records/20519585) | Tony Stone, 2026-06-03 | 2026-12-22, part | CC BY 4.0 | Recall with one and two model families | ours | measured |
| S11 | [SWR-Bench](https://arxiv.org/html/2509.01494) | Zhengran Zeng and others, 2026-06-05 | 2026-12-22, part | CC BY 4.0 | Low overlap between runs; gain from merging | ours | measured |
| S12 | [Scaling static analyses at Facebook](https://discovery.ucl.ac.uk/10084236/1/O%27Hearn%20AAM%20scaling-static-analysis-at-facebook.pdf) | Dino Distefano and others, 2019 | 2026-12-22, full | accepted manuscript, no licence seen; ideas only | Rules from past failures; list ignored, review comment acted on | ours | measured |
| S13 | [RepoAudit](https://arxiv.org/html/2501.18160v3) | Jinyao Guo and others, 2025-05-29 | 2026-12-22, part | CC BY 4.0 | Validation removes false bugs, keeps true ones | ours | measured |
| S14 | [Does bug prediction support human developers?](https://research.google/pubs/does-bug-prediction-support-human-developers-findings-from-a-google-case-study/) | Chris Lewis and others, 2013 | 2026-12-22, part | no licence seen; ideas only | No change in what developers did | ours | measured |
| S15 | [Code Red](https://arxiv.org/html/2203.04374) | Adam Tornhill and Markus Borg, 2022 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Defects in low-quality files | ours | measured |
| S16 | [Source code hotspots](https://arxiv.org/html/2602.13170v1) | Saleha Muzammil and others, 2026-02-13 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Bots and settings files dominate hotspots | ours | measured |
| S17 | [Rule of three](https://en.wikipedia.org/wiki/Rule_of_three_(statistics)) | Wikipedia contributors, undated | 2026-12-22, part | CC BY-SA 4.0; facts only | Error bound after a clean sample | ours | rule |
| S18 | [STORM](https://arxiv.org/html/2402.14207v2) | Yijia Shao and others, 2024-04-08 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Points of view widen the sources | ours | measured |
| S19 | [Failing to falsify](https://arxiv.org/html/2604.02485v1) | Ayush Rajesh Jhaveri and others, 2026-04-02 | 2026-12-22, part | CC BY 4.0 | Two rival rules raise discovery | ours | measured |
| S20 | [Evidence laundering](https://aclanthology.org/2026.emnlp-main.509/) | Ruihua Zhou and others, 2026-10 | 2026-12-22, part | CC BY 4.0 | Copies counted as independent sources; abstract gives no figures | ours | measured |
| S21 | [How citation distortions create unfounded authority](https://pubmed.ncbi.nlm.nih.gov/19622839/) | Steven Greenberg, 2009-07-20 | 2026-12-22, search result | not checked; ideas only | A belief grown through citation | ours | measured |
| S22 | [Search methods in reviews of complex evidence](https://ora.ox.ac.uk/objects/uuid:f86c8ec8-591e-4382-95f0-f93fc11b17a6) | Trisha Greenhalgh and Richard Peacock, 2005 | 2026-12-22, part | repository terms of use; ideas only | Shares found by planned search and by references | ours | measured |
| S23 | [DeepSearchQA](https://arxiv.org/html/2601.20975) | Nikita Gupta and others, 2026-01-28 | 2026-12-22, part | CC BY 4.0 | Early stopping, padding, gain from eight samples | ours | measured |
| S24 | [Verifiable by construction](https://arxiv.org/abs/2609.15964) | Jiashuo Zhang and others (revised 2026-11-12), 2026-09-14 | 2026-12-22, part | CC BY 4.0 | Exact quotations that do not support the claim | ours | measured |
| S25 | [How are citations wrong?](https://arxiv.org/html/2611.38957) | Qinyue Liu and others, 2026-11-28 | 2026-12-22, part | CC BY 4.0 | Kinds of mismatch and which are hard | ours | measured |
| S26 | [BibAgent](https://arxiv.org/html/2601.16993v1) | Peiran Li and others, 2026-01-12 | 2026-12-22, part | CC BY-NC-SA 4.0; ideas only | A scheme of citation errors; gain over plain reading | ours | measured |
| S27 | [Decomposition dilemmas](https://arxiv.org/html/2411.02400v2) | Qisheng Hu and others, 2025-02-15 | 2026-12-22, part | CC BY-NC-SA 4.0; ideas only | Splitting claims can hurt strong checkers | ours | measured |
| S28 | [Correlated errors in large language models](https://arxiv.org/abs/2506.07962) | Elliot Kim and others, 2025-06-09 | 2026-12-22, part | CC BY 4.0 | Models share wrong answers | ours | measured |
| S29 | [Are the perspectives really different?](https://lup.lub.lu.se/record/777841) | Björn Regnell and others, 2000 | 2026-12-22, part | no licence seen; ideas only | No significant difference between reading roles | ours | measured |
| S30 | [Stop overvaluing multi-agent debate](https://arxiv.org/html/2502.08788v3) | Hangfan Zhang and others, 2025-06-21 | 2026-12-22, part | CC BY 4.0 | Debate often fails to beat simple baselines | ours | measured |
| S31 | [The analysis of competing hypotheses in intelligence analysis](https://repository.mdx.ac.uk/item/8834v) | Mandeep Dhami and others, 2019-03-30 | 2026-12-22, part | CC BY-NC-ND 4.0; ideas only | Skipped steps, mixed effect, possible harm | ours | measured |
| S32 | [Expert personas don't improve factual accuracy](https://arxiv.org/abs/2512.05858) | Savir Basil and others, 2025-12-05 | 2026-12-22, part | CC BY 4.0 | No consistent gain from expert roles | ours | measured |
| S33 | [Devil's advocate versus authentic dissent](https://api.crossref.org/works/10.1002/ejsp.58) | Charlan Nemeth and others, 2001-11-13 | 2026-12-22, part | abstract in a public index, no licence seen; ideas only | A real dissenter did better than a role | ours | measured |
| S34 | [Capture-recapture models for estimating software defect content](https://doi.org/10.1109/32.852741) | Lionel Briand and others, 2000 | 2026-12-22, refused | person-only for agents (IEEE); ideas only | Too few inspectors make the estimate low, known from a search result only | ours | measured |
| S35 | [How experts evaluate information online](https://ed.stanford.edu/news/stanford-scholars-observe-experts-see-how-they-evaluate-credibility-information-online) | Stanford Graduate School of Education, 2017-10-24 | 2026-12-22, part | no licence seen; ideas only | Fact checkers leave the page to judge it | ours | measured |
| S36 | [Session-based test management](https://www.ida.liu.se/~TDDD04/labs/2019/exploratory_testing/stqe-sbtm.pdf) | Jonathan Bach, 2000-11 | 2026-12-22, full | magazine article on a course site, no licence seen; ideas only | Missions, session notes, debriefs | ours | asserted |
| S37 | [Few hiccupps](https://developsense.com/blog/2012/07/few-hiccupps) | Michael Bolton, 2012-07-23 | 2026-12-22, part | no licence seen; ideas only | Eleven things a product should agree with | ours | asserted |
