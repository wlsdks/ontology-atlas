---
title: What the best engineers see and do, and which parts help a coding agent
doc_type: research
status: current
area: process
date: 2026-12-22
---

# What the best engineers see and do, and which parts help a coding agent

**Question.** What do the best engineers do, step by step, that good senior
engineers do not, when they judge a design, find a root cause, build one slice,
review a change and split a large one? How do they see the problem differently?
Which of it is shown to help an agent built on a language model?

**Answer.** They write down what they expect before they look, so that a misfit
or a gap stands out (S45, unconfirmed). They keep track of what contradicts them
and change the problem before they choose an answer (S23, about scientists, not
engineers; S22, unconfirmed).
For agents, the measured gains come from outside the
model's own opinion: a map of affected tests (S9), a debugger (S4), a supplied
rule that must hold (S15), a visible slot for what may be absent (S13), and
independent attempts with a separate selector (S28). Telling a model to
criticise itself, to debate or to use higher quality standards did not reliably
help (S37, S39, S30), and no source shows that expert judgment transfers into a
brief (S43).

**How far to trust this.** Most sources were read as an abstract or through a
fetching tool's summary; `citation-checker` then read the claims against their
links on 2026-12-22. Five sources are search results only; claims resting on
them, or on a page that check could not open, are called unconfirmed here.
Many of the 2026 papers are preprints. The grouping, the
ranking, the outputs and the wording of every agent action are ours, and none
was tried in this repository. Studies of expert perception concern designers,
fire commanders and artists, seldom programmers.
[How respected engineers decide](2026-12-21-how-top-engineers-decide.md) already
covers cost estimates, types, deep modules and evidence before verdict; they are
not repeated.

In each table the first row is about seeing, the rest about steps, ranked by how
much we expect them to change an agent's result.

## 1. Judging or choosing a design

| Practice | Rests on, strength | For agents? | Output that can be checked |
|---|---|---|---|
| 1a. **Move the vantage point before choosing.** Treat the request as one frame. Write two others: drop a stated requirement, or treat the obstacle as the asset. Keep a frame only if it makes a different design the obvious one. | Nine experienced designers all restructured the task they were given (S22, unconfirmed). Two experiments, 42 and 34 people: the same wishes called requirements produced less original, more practical designs (S21). Hamming, anecdote (S23). Problem finding goes with creativity only modestly, r = .22 over 40 studies (S24, unconfirmed). | Not tested on software design. Asking for the governing principle first raised an older model by 7 to 27 % on question answering (S46). | Three frames, the design each makes obvious, and the fact that rejected two of them. |
| 1b. **State what must go right,** then run each rule through crashes, retries and reordering. | Practitioner account from a cloud provider: a data-loss bug needed 35 steps to show; tests and reviews had been missing such design bugs (S20). | Yes for finding bugs: given the violated rule, review found 20 of 21 old logic bugs, against 11 without it (S15). Not tested for choosing designs. Models are weak at inventing the rules (S15). | A list of rules, each with its source and the shortest sequence that could break it. |
| 1c. **Two unlike designs, made apart, then one is picked.** The authors do not see each other's; another agent picks; nothing is blended. | Anecdote for "design it twice" (S26). Parallel prototyping gave better design results than serial work (S25, title only; sample size and follow-up unconfirmed). | Partly: over 42 tasks a mixed-model team with a judge won .810 against one model, a same-model team .512, and blending never won (S28). Choosing is the weak step: one system had the right fix among its candidates for 69.8 % of issues but picked it for 57.4 % (S29). | Two notes with separate authors, the test that separated them, the selector's reason. |
| 1d. **Try the next change on it.** Name three likely later changes and count the files each would touch. | Argued from one worked example (S31, unconfirmed). | The problem is measured, the remedy is not: when agents extend their own code, structure worsened in 77 % of runs, and plan-first or quality prompts did not stop it (S30). | A table of change, files touched, public names changed. |

**Opposite evidence.** Experienced fire commanders seldom compared options; they
took the first workable one and played it forward (S27, unconfirmed). So 1c is
for choices that are hard to reverse, and 1b is the cheaper default, a split
that rests on this unconfirmed source.

## 2. Finding the root cause of a hard bug

| Practice | Rests on, strength | For agents? | Output that can be checked |
|---|---|---|---|
| 2a. **Predict, then look, and keep the misfit.** Before each run, write what should appear. What does not fit is the lead, not noise. | Field theory: experts hold sharper expectations, and explaining a misfit away fixes the wrong picture in place (S45, unconfirmed); writing the expectation first rests on this alone. Hamming and Darwin kept track of contrary evidence (S23), anecdote about scientists. | Not tested. Related: in 1,184 failed terminal runs, out of 3,843 collected, the decisive error came at a median of step 7, mostly from misusing information already in hand (S6). | A log with expected, seen, and does not fit. The final cause must explain every misfit row. |
| 2b. **Get runtime evidence and trace back from the wrong output.** | 28 developers: those given a trace-back procedure got further (p = .0008) (S2). | Yes: tests of several faces plus debugger diagnosis raised solved issues by 8.0 to 8.9 points (S4); a debugging helper gave over 20 % for certain models (S5). | The chain from wrong output to cause, each link with an observed value; a link without one is marked unproven. |
| 2c. **Reproduce a second face before fixing.** Reach the same failure by another path. | Practitioner: look for a bug's relatives (S3). | One test was not enough, small study: handing an agent one reproducing test moved solved issues by -3, -3 and -1 out of 100 tried overall (-1, 0 and +2 only on the fail-to-pass subset), partly because it fixed only that face; tests that never turned green cost 2 to 3 issues (S4). | Two reproductions with different entry paths, both red before and green after. |
| 2d. **Hold rivals and split them.** At least three causes with rough odds; run the cheapest check that removes about half. | 20 developers held a median of two hypotheses, 11 % right at first. Given two candidates, 16 of 20 were fixed against 11 of 20 (S1). The halving rule is a practitioner's (S3). | Not isolated. The helpful list in S1 contained the true cause, which an agent cannot promise. | Each rival, the check that would remove it, the result. |

## 3. Building one slice right the first time

| Practice | Rests on, strength | For agents? | Output that can be checked |
|---|---|---|---|
| 3a. **Treat the brief as a claim about today.** Ask first whether the change is still needed, and accept "no change needed" as success. | Our reading of S8; no study of experts found. | Yes, with a price: on 200 tasks needing no change, wrong edits fell from 35.0 to 19.5 % and from 39.5 to 11.5 %, while missed fixes on half-fixed code rose from 70.7 to 81.3 % and from 77.3 to 93.6 %. "Reproduce first" alone did little or harm (S8). | One line: what the code does today, the command, the head. When part is done, a list of what is still missing. |
| 3b. **Map the affected tests before editing.** | No study of experts used. | Yes: tests broken by the change fell from 6.08 to 1.82 %; an instruction to work test-first raised them to 9.94 % (S9). Two small models. | Files to change, their callers, the tests that reach them; that list is what runs. |
| 3c. **Break it on purpose.** | No study of experts used. | The gap is measured, the remedy is ours: model-written tests caught 71 % of ordinary planted faults but 40 % of realistic ones (S10), and asking agents to write more tests did not raise solved tasks (S11). | For each new test, the one-line break that turned it red. |
| 3d. **Check the riskiest assumption first, then in small even steps.** | 39 professionals: short, even cycles went with quality; test order did not (S12). | Correlation: over 9,374 runs, gathering context and checking work predicted success (S7). Early errors decide (S6). | A first commit or note that proves or drops the riskiest assumption before other edits. |

## 4. Reviewing somebody else's change

| Practice | Rests on, strength | For agents? | Output that can be checked |
|---|---|---|---|
| 4a. **Write the change you expect before opening the diff,** then look for each part. A gap is hard to see unless it has a slot. | Expert expectation theory; writing the expected change first rests on it alone (S45, unconfirmed). | The mechanism is measured, not the full practice: one model scored 97.1 (F1) at spotting unrelated lines inserted into a code change and 35.7 at naming changed lines left out of it; a visible gap marker raised 35.7 to 64.9 (S13). 2025 models. | A table of expected callers, states, tests and documents, each found at a line or missing. |
| 4b. **Look blind first.** Read code without the description, commit messages or comments that vouch for it; then read the intent. | No study of people used. | Yes for security: a strong "no bugs here" lowered detection from 97.4 to 75.5 % and 95.7 to 88.8 % in two models. Removing such text restored every case not already missed (S14). | A verdict on the code dated before the intent was opened, and what changed after. |
| 4c. **Rule, input, result.** Take rules from the specification, build an input that would break each, run it. | Practitioner (S20). | Supplied rules: 20 of 21 against 11 (S15). In one campaign ten reviewers agreed on a flaw that did not exist and one run disproved it (S16). | For each finding a rule, an input and an observed result; without a run it is a suspicion. |
| 4d. **A second, separate pass from the other end,** by another model where possible. Merge, then check. | 106 people: 64 % lower odds of finding one of two defects when its file came last (S19). | Several reviews merged raised F1 by up to 43.67 % (S17). At equal cost, two model families found 66.2 % of critical defects, one repeated model 61.3 %, and repeats flattened after about three (S18, vendor). The order effect was not tested on models. | Findings by pass, and which only one pass saw. |

**A cost to know.** Asking a model for the explanation and the fix together with
the verdict raised rejection of correct short programs from 10.6 to 16.0 %
(S47). Decide first; write the fix after the defect is shown.

## 5. Splitting a large change

| Practice | Rests on, strength | For agents? | Output that can be checked |
|---|---|---|---|
| 5a. **See decisions, not steps or files.** Ask which choice, if wrong, would force two slices to change. Hide each such choice in one slice. | Parnas, argued from one example (S31, unconfirmed). | Partly: naming one owner of contested code cut conflicts from 67 to 18 % of runs, when the other task was known (S33). | A list of decision, owner slice, what others may know. Two owners means one slice. |
| 5b. **Sort every pair of slices.** Independent and complementary pairs may run together; contradictory ones run in turn. | No study of experts used. | Yes: on contradictory pairs one agent solved 62 %, two in parallel 16 %, with messages 20 %, by hand-off 54 % (S33). | A table of pairs, each with the behaviour both touch. |
| 5c. **Commit the shared contract first:** names, types, data shapes, rules, and a test that joins the parts. | Practitioner: dependent files stay in one shard (S35). | Yes: two agents building one class passed 58.2 % with a full specification and 24.6 % with bare signatures, on 51 tasks. Giving the merger the full text brought 88.9 %, on a different set of 53 tasks (S32). Their opposed habits were planted. | A commit every slice starts from, that compiles, with one joining test per seam. |
| 5d. **Add, move, remove; then announce.** New beside old, move callers, delete the old. After each merge, tell open slices what changed. | Practitioner account for add, move, remove (S36). The note after a merge rests on S34 alone. | Partly: after planted interface changes 105 of 108 runs failed despite clean merges; a note on the finished change saved 89 (S34). | Each slice passes alone; a note per merge with changed names, meaning and affected callers; the removal has an owner. |

**Opposite evidence.** Coordinated parallel agents beat one agent on two
benchmarks (S48). In real reviewed pairs of changes only 1 of 834 runs
interfered (S34). Splitting is worth it when 5b finds no contradiction.

## 6. What lifts a model above its usual answer

| Method | Verdict | Rests on |
|---|---|---|
| Independent attempts, then selection | Helps, and the selector limits it. Blending did not help. | S28, S29, S17 |
| Unlike vantage points | Helps when the models differ. Different roles given to one model: no clean test found. | S28, S18, S39 |
| Checks from outside: tests, a debugger, supplied rules | The most consistent gains we found. | S4, S5, S9, S15 |
| Examples of past work | Help when well chosen and summarised; unfiltered ones did little or harm. | S41 |
| Self-criticism with no new evidence | Not reliable; sometimes worse. Some tasks gain. | S37, S38 |
| Debate between agents | Often no better than one agent, even with more compute. | S39 |
| Longer thinking | Mixed: a small gain at seeing absence, no significant effect on needless edits, lower accuracy on tasks built to show it. | S13, S8, S40 |
| "Avoid sloppy code", or plan first | The first gave a cleaner start; neither stopped the decline, and both solved fewer tasks. | S30 |
| An expert's published thinking as a skill | Not shown to transfer judgment: every condition, also none, found 94 to 97 % of planted issues. | S43 |

## 7. Famous but not supported

- **Test-first order as the source of quality.** Order had no important effect
  among professionals (S12); guided test-first work met no more requirements
  (S2); as an instruction it raised an agent's regressions (S9). Keep the small
  steps and the seen failure.
- **The rule that late defects cost far more.** 171 projects showed no
  consistent rise (S44). All used one process, so this is absence of support,
  not proof against it. Do not use it to justify long review of reversible work.

## What the current briefs lack

- **Principal engineer:** starts from the change as given and builds two designs
  only when they are close. Missing 1a, 1c made apart, 1d.
- **Bug fixer:** has reproduction, reading before fixing and siblings. Missing a
  prediction log (2a, its first step unconfirmed), a second face before the fix
  (2c), rivals (2d).
- **Implementer:** restates the task but does not test its premise (3a); no map
  before editing (3b); no break per test (3c).
- **Code reviewer:** avoids the author's report but not commit messages or
  comments (4b); has no expectation table (4a, unconfirmed) and one pass (4d).
- **Work splitter:** forbids shared files, which does not catch 5b or a clean
  merge that breaks meaning (5d); lists decisions but commits no contract (5c).

Replace lines rather than add them: repository instruction files raised cost by
over 20 % and generally did not raise success, though agents followed them
(S42).

## What stays unproven

- Whether any of this improves our agents. Replaying past changes with known
  defects, old brief against new, scored blind, would settle it. The set must be
  hard enough that the old brief fails often, or it hits the ceiling S43 hit.
- Whether an agent that writes its own expectation or rules gains as much as one
  given them. S15 suggests not.
- Whether reframing helps a model with design. No measurement was found.
- Refused: openscholar.uga.edu, thereader.mitpress.mit.edu, fs.usda.gov,
  pure.royalholloway.ac.uk, digitalcollections.gmu.edu, oro.open.ac.uk and
  apps.dtic.mil. Books by Zeller, Agans, Ousterhout and Klein were not read.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Using hypotheses as a debugging aid](https://ar5iv.labs.arxiv.org/html/2005.13652) | Alaboudi and LaToza, 2020 | 2026-12-22, part | licence not checked; ideas only | Few, mostly wrong early hypotheses; candidates help | ours | measured |
| S2 | [Explicit programming strategies](https://ar5iv.labs.arxiv.org/html/1911.00046) | LaToza and others, 2020 | 2026-12-22, part | licence not checked; ideas only | Tracing back helped; test-first met no more requirements | ours | measured |
| S3 | [How to debug](https://blog.regehr.org/archives/199) | John Regehr, 2010-07-04 | 2026-12-22, part | no licence seen; ideas only | Odds over causes, halving checks, relatives | ours | asserted |
| S4 | [SWE-Doctor](https://arxiv.org/html/2607.00990v1) | Yaoqi Guo and others, 2026-07-01 | 2026-12-22, part | CC BY 4.0 | Runtime diagnosis; one test is not enough | ours | measured |
| S5 | [Debug2Fix](https://arxiv.org/abs/2602.18571) | Garg and Huang, 2026-04-21 | 2026-12-22, part | CC BY-NC-ND 4.0 | Debugger helper, over 20 % for certain models | ours | measured |
| S6 | [Failure is a process](https://arxiv.org/abs/2607.09510) | Zhao and others, 2026-12-07 | 2026-12-22, part | licence not checked; ideas only | Decisive errors come early | ours | measured |
| S7 | [Beyond resolution rates](https://arxiv.org/abs/2604.02547) | Mehtiyev and Assunção, 2026-04-02 | 2026-12-22, part | CC BY 4.0 | Context and checking predict success | ours | measured |
| S8 | [Coding agents don't know when to act](https://arxiv.org/html/2605.07769) | Gloaguen and others, 2026-05-08 | 2026-12-22, part | CC BY 4.0 | Needless edits, effect and price of allowing none | ours | measured |
| S9 | [TDAD](https://arxiv.org/abs/2603.17973) | Alonso and others, 2026-03-19 | 2026-12-22, part | CC BY 4.0 | Test map lowers regressions; procedure alone raises them | ours | measured |
| S10 | [SWE-Mutation](https://arxiv.org/abs/2605.22175) | Yuxuan Sun and others, 2026-05-21 | 2026-12-22, part | CC BY-NC-SA 4.0 | Model-written tests miss realistic faults | ours | measured |
| S11 | [Rethinking agent-generated tests](https://arxiv.org/abs/2602.07900) | Zhi Chen and others, 2026-11-09 | 2026-12-22, part | licence not checked; ideas only | More tests, same solved tasks | ours | measured |
| S12 | [A dissection of test-driven development](https://arxiv.org/abs/1611.05994) | Fucci and others, 2016-11-18 | 2026-12-22, part | licence not checked; ideas only | Small even cycles, not order | ours | measured |
| S13 | [AbsenceBench](https://arxiv.org/html/2506.11440v1) | Fu and others, 2025-06-13 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Absence is hard to see; markers help | ours | measured |
| S14 | [When AI agrees too much](https://arxiv.org/html/2603.18740) | Alexopoulos and others, 2026-10-27 | 2026-12-22, part | CC BY-SA 4.0 | Framing lowers detection; removing it restores | ours | measured |
| S15 | [Finding logic bugs](https://www.anthropic.com/research/finding-logic-bugs) | Fleischer and others, 2026-12-02 | 2026-12-22, part | no licence seen; ideas only | 20 against 11 of 21 with the rule supplied | ours | measured |
| S16 | [Refute-or-Promote](https://arxiv.org/abs/2604.19049) | Abhinav Agarwal, 2026-04-21 | 2026-12-22, part | licence not checked; ideas only | A run disproved ten agreeing reviewers | ours | measured |
| S17 | [SWR-Bench](https://arxiv.org/abs/2509.01494) | Zeng and others, 2026-06-05 | 2026-12-22, part | licence not checked; ideas only | Merged reviews raise F1 | ours | measured |
| S18 | [More agents, fewer blind spots](https://blog.github.com/ai-and-ml/github-copilot/more-agents-fewer-blind-spots-inside-github-copilot-code-review/) | Carderera de Diego and Defoin, 2026-11-30 | 2026-12-22, part | no licence seen; ideas only | Mixed models beat repeats at equal cost | ours | measured |
| S19 | [First come first served](https://arxiv.org/abs/2208.04259) | Fregnan and others, 2022-08-08 | 2026-12-22, part | licence not checked; ideas only | Last file gets less scrutiny | ours | measured |
| S20 | [Amazon and formal methods, abridged](https://lamport.azurewebsites.net/tla/amazon-excerpt.html) | Newcombe and others, 2015 | 2026-12-22, part | no licence seen; ideas only | State what must go right; 35-step bug | ours | asserted |
| S21 | [Requirements framing affects design creativity](https://arxiv.org/abs/1902.11278) | Mohanani and others, 2019-02-28 | 2026-12-22, part | licence not checked; ideas only | Calling a wish a requirement narrows design | ours | measured |
| S22 | [Co-evolution of problem and solution](https://oro.open.ac.uk/3278) | Dorst and Cross, 2001 | 2026-12-22, search result | not checked; ideas only | Nine designers restructured the task | ours | measured |
| S23 | [You and your research, transcript](https://www.cs.virginia.edu/~robins/YouAndYourResearch.html) | Richard Hamming, 1986-03-07 | 2026-12-22, part | no licence seen; ideas only | Change the problem; track misfits | ours | asserted |
| S24 | [Problem finding and creativity, dissertation](https://openscholar.uga.edu/record/21269) | Ahmed Abdulla, 2016 | 2026-12-22, search result | not checked; ideas only | r = .22 over 40 studies | ours | measured |
| S25 | [Parallel prototyping](https://protolab.ucsd.edu/?p=3561) | Dow and others, 2010 | 2026-12-22, part | not checked; ideas only | Title only: parallel beat serial | ours | measured |
| S26 | [Review of A Philosophy of Software Design](https://blog.pragmaticengineer.com/a-philosophy-of-software-design-review/) | Gergely Orosz on John Ousterhout, undated | 2026-12-22, part | not checked; ideas only | Design it twice | ours | asserted |
| S27 | [Fireground command research](https://apps.dtic.mil/sti/tr/pdf/ADA226146.pdf) | Gary Klein, undated | 2026-12-22, search result | not checked; ideas only | Experts seldom compare options | ours | measured |
| S28 | [When agents disagree](https://arxiv.org/abs/2603.20324) | Maryanskyy and others, 2026-07-21 | 2026-12-22, part | CC0 on version 1 | Selection matters; blending fails | ours | measured |
| S29 | [CodeMonkeys](https://arxiv.org/abs/2501.14723) | Ehrlich and others, 2025-02-03 | 2026-12-22, part | licence not checked; ideas only | Gap between candidates and choice | ours | measured |
| S30 | [SlopCodeBench](https://arxiv.org/html/2603.24755) | Orlanski and others, 2026-05-07 | 2026-12-22, part | CC BY 4.0 | Decline over extensions; quality prompts fail | ours | measured |
| S31 | [Criteria for decomposing systems](https://apps.dtic.mil/sti/tr/pdf/AD0773837.pdf) | David Parnas, 1971 | 2026-12-22, search result | not checked; ideas only | Split by decisions likely to change | ours | asserted |
| S32 | [The specification gap](https://arxiv.org/html/2603.24284) | Camilo Chacón Sartori, 2026 | 2026-12-22, part | licence not checked; ideas only | Full shared text beats conflict reports | ours | measured |
| S33 | [Coordination in shared codebases](https://arxiv.org/html/2611.00314v1) | Mediratta and others, 2026-10-30 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Contradictory work needs a hand-off | ours | measured |
| S34 | [Passes alone, fails together](https://arxiv.org/html/2609.25396v1) | Xia and others, 2026-09-21 | 2026-12-22, part | CC BY 4.0 | Clean merges that break; notes repair; rare in real pairs | ours | measured |
| S35 | [Large-scale changes](https://abseil.io/resources/swe-book/html/ch22.html) | Hyrum Wright, 2020 | 2026-12-22, part | CC BY-NC-ND 4.0; ideas only | Shards that stand alone | ours | asserted |
| S36 | [Parallel change](https://martinfowler.com/bliki/ParallelChange.html) | Danilo Sato, 2014-05-13 | 2026-12-22, part | no licence seen; ideas only | Add, move, remove | ours | asserted |
| S37 | [Models cannot self-correct reasoning yet](https://arxiv.org/abs/2310.01798) | Huang and others, 2024-03-14 | 2026-12-22, part | licence not checked; ideas only | No gain without outside feedback | ours | measured |
| S38 | [When does self-correction help](https://arxiv.org/abs/2606.23196) | Stav and others, 2026-06-22 | 2026-12-22, part | licence not checked; ideas only | Depends on the task | ours | measured |
| S39 | [Stop overvaluing multi-agent debate](https://arxiv.org/abs/2502.08788) | Hangfan Zhang and others, 2025-06-21 | 2026-12-22, part | licence not checked; ideas only | Debate often no better; mixing models helps | ours | measured |
| S40 | [Inverse scaling in test-time compute](https://arxiv.org/abs/2507.14417) | Gema and others, 2025-12-15 | 2026-12-22, part | licence not checked; ideas only | Longer reasoning can hurt | ours | measured |
| S41 | [SWE Context Bench](https://arxiv.org/abs/2602.08316) | Jiayuan Zhu and others, 2026-05-06 | 2026-12-22, part | licence not checked; ideas only | Chosen experience helps, unfiltered does not | ours | measured |
| S42 | [Evaluating AGENTS.md](https://arxiv.org/abs/2602.11988) | Gloaguen and others, 2026-09-29 | 2026-12-22, part | licence not checked; ideas only | Cost up, success generally not | ours | measured |
| S43 | [mimeo](https://arxiv.org/html/2609.00453) | Timothy Kassis, 2026-08-31 | 2026-12-22, part | CC BY 4.0 | Expert skills: judgment transfer not shown | ours | measured |
| S44 | [Are delayed issues harder to resolve](https://arxiv.org/abs/1609.04886) | Menzies and others, 2016-09-16 | 2026-12-22, part | licence not checked; ideas only | No rise in cost over 171 projects | ours | measured |
| S45 | [Sensemaking report](https://apps.dtic.mil/sti/pdfs/ADA469770.pdf) | Gary Klein and others, 2007 | 2026-12-22, search result | not checked; ideas only | Expectations expose misfits | ours | asserted |
| S46 | [Take a step back](https://arxiv.org/abs/2310.06117) | Zheng and others, 2024-03-12 | 2026-12-22, part | licence not checked; ideas only | Principle first, gains on older models | ours | measured |
| S47 | [Explanations and fixes in code review](https://arxiv.org/html/2611.39209) | Sabry Farrag, 2026-11-29 | 2026-12-22, part | CC BY 4.0 | Asking for a fix raises false rejection | ours | measured |
| S48 | [Asynchronous software engineering agents](https://arxiv.org/abs/2603.21489) | Geng and Neubig, 2026-07-08 | 2026-12-22, part | licence not checked; ideas only | Coordinated branches beat one agent | ours | measured |
