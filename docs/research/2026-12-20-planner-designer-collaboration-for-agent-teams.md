---
title: How planners and designers work together, and what carries over to agents
doc_type: research
status: current
area: process
date: 2026-12-20
---

# How planners and designers work together, and what carries over to agents

**Question.** Which working patterns make a product planner and a product
designer collaborate at their best, and which of them carry over to a team of
agents (planner, designer, content designer, implementer) that builds desktop
screens?

**Answer.** The designer frames the problem with the planner before anything is
built, on a rough shared artifact that already holds real data and real copy
(S1, S2, S4, S6, S8). Quality then comes from comparing several distinct
directions and critiquing them against stated objectives (S9, S10, S16, S17).
For agents, the critic must be a separate, calibrated evaluator that looks at
the running screen: a model praises its own design work (S19, S21).

Most sources are practitioners' own accounts. The measured findings are the
survey in S3, the older studies NN/g cites in S9, the papers S21 to S23, and
the costs and round counts in S19.

## 1. The designer frames the problem with the planner, from the start

The product trio (planner, designer, engineer) shares one outcome and works
together from choosing the opportunity to testing solutions. It replaces the
sequence in which requirements go to a designer and mockups go to engineers,
which Torres links to rework and late projects (S1). NN/g gives design
authority over user needs and the framing of the problem, the planner viability,
metrics and scope, and keeps design involved through the build, because edge
and exception states surface late (S2).

The opposite view, from the same school: in a survey of about 2,000 people,
30.3 % said trio members had an equal say only sometimes or never. The most
cited reason was a planner deciding alone. Designers spread over several teams
lacked context and spoke less (S3).

**For agents.** The planner and designer agents draft the brief together, and
can message each other while doing it. The designer is a co-author of the brief,
not a reviewer called after the build. The implementer starts only after both
have signed the brief.

## 2. Shape at the right level of detail, inside an appetite

Shape Up separates shaping from building. Shaped work is rough (visibly
unfinished, leaving room for the designer), solved (the main parts connect and
big risks are settled) and bounded (a time budget and stated cuts) (S4).
Shaping is mostly interaction design and needs technical literacy (S4); a small
senior group does it before work is committed (S7). The appetite is a time budget
set before design. It works as a constraint that shapes the design, where an
estimate only prices one (S5). Two artifacts hold the level of detail. A
breadboard lists places, the affordances in each (interface copy counts as one)
and the lines between them. A fat-marker sketch is too coarse to hold detail
(S6). Wireframes are too concrete and a short sentence too vague (S4).

**For agents.** The planner writes the appetite and the cut list. The designer
and content designer fill in the breadboard: every place, every control, every
label in real words. The brief is ready when it is rough, solved and bounded.
This is where a rule such as one shared anatomy for every kind of decision gets
written.

## 3. Design with real data and real words

GDS designers advise against placeholder text and joke names in any prototype
a user will see. Content design and interaction design should work on the
prototype from the start, and as a design matures it should move to real data,
because invented scenarios skew results (S8). Shape Up's call for rough work (S4,
S6) is about visual detail, not invented content: a breadboard uses words
instead of pictures and counts interface copy as an affordance (S6). Having the
content designer write those words for real is this document's proposal, not
S6's.

**For agents.** Whoever draws a screen draws it from the real data the screen
will show, taken from a real folder or the running app. A fixture is allowed only
for a state the real data lacks, and is labelled as one. The content designer
writes the words before the visual pass. Three identical rows would show at once
in such a mockup.

## 4. Diverge, then compare rather than judge

The Double Diamond pairs a widening phase with a narrowing one and is not linear
(S11). In the GV sprint each person sketches, then the group critiques and
decides (S12). NN/g recommends at least three cheap alternatives and about
five at most. It advises against picking a winner: merge the best ideas into one
design and iterate it two or three times. Its cited 1996 study found merging beat
picking the best of four (S9). Torres argues "which is best?" is easier to
answer than "is this good?", and narrows to three to five options (S10). Two
measured papers point the same way, but we saw only search results: parallel
prototyping gave better and more varied work (S13), and users shown three designs
critiqued more (S14). Apple's reported "ten to three to one" rests on one 2008
retelling of a talk (S15); it is unconfirmed.

**For agents.** The designer produces three distinct directions, each from a
fresh context so the first does not anchor the rest. The planner and content
designer compare them against the brief, and the designer merges the best into one.

## 5. Critique against objectives, not reactions

Connor and Irizarry define critique as examining a design against the
objectives it was meant to meet. Its output is observations, not a list of
changes, and the designer turns those into changes afterwards (S16). NN/g's
format: the presenter states goals, context and the kind of feedback wanted. A
rotating facilitator turns opinions into questions about goals. Critique is
separate from approval (S17). Figma's engineering crits borrow the design-crit
form: reviewers write silently and in parallel, suggestions not mandates, and
the crit is not an approval (S18).

**For agents.** The designer presents the artifact with its objectives and the
question it wants answered. The planner and content designer each write a
critique without seeing the other's. Each point names the objective it serves,
for example which element of the screen should lead. Approval is a separate
step, by the owner.

## 6. A separate, calibrated evaluator on the live screen

Anthropic's evaluator-optimizer pattern pairs a generator with an evaluator in a
loop. It fits when criteria are clear and a stated critique measurably helps.
The same article advises stopping conditions, such as a maximum number of
iterations, for agents in general (S20). Applied to
frontend design, agents rated their own work too favourably. A separate
evaluator was easier to make sceptical, though it stayed generous and took
several rounds of calibration. It used the live page, not only screenshots. It
scored design quality, originality, craft and functionality, weighting the first
two because craft and function were already fine by default. Runs took 5 to 15
rounds. Scores rose unevenly and then flattened, and the author sometimes
preferred a middle round (S19). A full harness cost about 20 times a solo run
and does not pay when the task is within the model's reach (S19).

The opposite claim: Self-Refine reports about 20 % absolute gain on average over
seven tasks with one model
drafting, critiquing and refining (S22). On reasoning, without outside feedback,
models often fail to correct themselves (S21). Expert critique examples with visual prompting
raised model UI feedback by 55 % on an unnamed metric, still below human evaluators (S23).

**For agents.** The designer agent does not grade its own screen. A critic
agent, primed with the owner's past critiques as examples, grades the running
screen against weighted criteria: whether it decides rather than reports, and
originality, above craft. The loop stops at the threshold, when scores flatten,
or at a cap of a few rounds; the owner makes the last call. The frontend-design
skill already asks for a plan reviewed against generic defaults before code
(S28).

## 7. One team owns quality after the build

Linear judges decisions by whether they improve quality, keeps one team from
concept to finish without handoffs, and fixes bugs within seven days (S24).
Its builders could not see small flaws in what they had built. A weekly session
of small fixes logged over 1,000 in two years (S25). Saarinen treats the spec as
the floor (S26). Stripe's people use the product end to end as customers and log
friction (S27).

**For agents.** After the implementer finishes, the designer and content designer
use the real screen end to end and log friction; the implementer fixes it before
the owner sees it.

## What stays unproven

- Whether a separate critic lifts our screens. The only design evidence is one
  author's small number of runs (S19). Replaying a few past screens with and
  without the critic, and having the owner rank them blind, would settle it.
- The measured diverge findings (S13, S14) rest on search results; reading the
  papers would confirm them. Apple's process (S15) has no primary source.
- How Stripe's internal quality review works was in an interview we did not
  open (S29).
- Two Linear pages held a line addressed to agents; it was not followed.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Product trio](https://www.producttalk.org/product-trio/) | Teresa Torres, 2021-05-05 | 2026-12-20, part | no licence seen; ideas only | Trio shares one outcome from start to end; sequence causes rework | ours | asserted |
| S2 | [The product triad: design's role](https://www.nngroup.com/articles/the-product-triad-designs-role/) | Pavel Samsonov, 2025-07-18 | 2026-12-20, part | all rights reserved; ideas only | Design frames the problem and stays through build | ours | asserted |
| S3 | [12 hurdles to effective product trio collaboration](https://www.producttalk.org/hurdles-effective-product-trio-collaboration/) | Melissa Suzuno, 2024-10-09 | 2026-12-20, part | no licence seen; ideas only | 30.3 % without equal say; planner decides alone; designers lack context | ours | measured |
| S4 | [Shape Up, chapter 2](https://basecamp.com/shapeup/1.1-chapter-02) | Ryan Singer, undated | 2026-12-20, part | all rights reserved; ideas only | Rough, solved, bounded; wireframes too concrete | ours | asserted |
| S5 | [Shape Up, chapter 3](https://basecamp.com/shapeup/1.2-chapter-03) | Ryan Singer, undated | 2026-12-20, part | all rights reserved; ideas only | Appetite as a design constraint | ours | asserted |
| S6 | [Shape Up, chapter 4](https://basecamp.com/shapeup/1.3-chapter-04) | Ryan Singer, undated | 2026-12-20, part | all rights reserved; ideas only | Breadboard and fat-marker sketch; copy is an affordance | ours | asserted |
| S7 | [Shape Up, introduction](https://basecamp.com/shapeup/0.3-chapter-01) | Ryan Singer, undated | 2026-12-20, part | all rights reserved; ideas only | A small senior group shapes before betting | ours | asserted |
| S8 | [Prototyping tips](https://designnotes.blog.gov.uk/2015/03/19/prototyping-tips/) | Joe Lanman, 2015-03-19 | 2026-12-20, part | Open Government Licence v3.0 | No placeholder text; content and design together; real data | ours | asserted |
| S9 | [Parallel and iterative design](https://www.nngroup.com/articles/parallel-and-iterative-design/) | Therese Fessenden, 2024-12-03 | 2026-12-20, part | all rights reserved; ideas only | 3 to 5 alternatives, merge, iterate; cited 1996 figures | ours | measured |
| S10 | [Compare and contrast decisions](https://www.producttalk.org/compare-and-contrast-decisions/) | Teresa Torres, 2017-09-13 | 2026-12-20, part | no licence seen; ideas only | Compare options instead of judging one; 3 to 5 | ours | asserted |
| S11 | [Framework for Innovation](https://www.designcouncil.org.uk/our-resources/framework-for-innovation/) | Design Council, undated | 2026-12-20, part | CC BY 4.0 | Widen then narrow; not linear | ours | asserted |
| S12 | [The Design Sprint](https://www.gv.com/sprint/) | GV, undated | 2026-12-20, part | all rights reserved; ideas only | Sketch alone, then critique and decide | ours | asserted |
| S13 | [Parallel prototyping leads to better design results](https://hci.stanford.edu/publications/2010/parallel-prototyping/ParallelPrototyping2010-submitted.pdf) | Steven P. Dow and others, 2010 | 2026-12-20, search result | no licence seen; ideas only | Parallel beat serial on results and diversity (unconfirmed) | ours | measured |
| S14 | [Getting the right design and the design right](https://www.microsoft.com/en-us/research/?p=151922) | Maryam Tohidi and others, 2006 | 2026-12-20, search result | not checked; ideas only | Three designs drew more critique than one (unconfirmed) | ours | measured |
| S15 | [Insight into Apple's design process](https://www.macrumors.com/2008/03/13/insight-into-apples-design-process/) | MacRumors, 2008-03-13 | 2026-12-20, search result | not checked; ideas only | Ten to three to one, retold (unconfirmed) | ours | asserted |
| S16 | [Understanding the rules of critique](https://www.oreilly.com/ideas/understanding-the-rules-of-critique) | Adam Connor, Aaron Irizarry, 2015-10-06 | 2026-12-20, part | no licence seen; ideas only | Critique against objectives; output is observations | ours | asserted |
| S17 | [Design critiques](https://www.nngroup.com/articles/design-critiques/) | Sarah Gibbons, 2016-10-23 | 2026-12-20, part | all rights reserved; ideas only | Roles, stated goals, reframing, not approval | ours | asserted |
| S18 | [How we engineer feedback at Figma with eng crits](https://www.figma.com/blog/how-we-run-eng-crits-at-figma/) | Laura Pang, 2024-02-29 | 2026-12-20, part | Figma terms; no licence seen; ideas only | Silent parallel written critique; not approval | ours | asserted |
| S19 | [Harness design for long-running apps](https://www.anthropic.com/engineering/harness-design-long-running-apps) | Prithvi Rajasekaran, 2026-03-24 | 2026-12-20, part | no licence seen; ideas only | Separate evaluator, weighted criteria, live page, rounds, cost | ours | measured |
| S20 | [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents) | Erik S., Barry Zhang, 2024-12-19 | 2026-12-20, part | no licence seen; ideas only | Evaluator-optimizer fit; the stop condition is general agent advice | ours | asserted |
| S21 | [Large language models cannot self-correct reasoning yet](https://arxiv.org/abs/2310.01798) | Jie Huang and others, 2023-10-03 | 2026-12-20, part | CC BY 4.0 | Self-correction without outside feedback often fails | ours | measured |
| S22 | [Self-Refine](https://arxiv.org/abs/2303.17651) | Aman Madaan and others, 2023-03-30 | 2026-12-20, part | CC BY 4.0 | One model drafting and refining gained about 20 points | ours | measured |
| S23 | [UICrit](https://arxiv.org/abs/2407.08850) | Peitong Duan and others, 2024-07-11 | 2026-12-20, part | arXiv non-exclusive licence; ideas only | Examples lift model UI critique 55 %, below humans | ours | measured |
| S24 | [Why is quality so rare?](https://linear.app/blog/why-is-quality-so-rare) | Karri Saarinen, 2025-05-27 | 2026-12-20, part | Linear owns its materials; ideas only | Quality as the test; one team, no handoffs | ours | asserted |
| S25 | [Quality Wednesdays](https://linear.app/blog/quality-wednesdays) | Tuomas Artman, 2025-08-13 | 2026-12-20, part | Linear owns its materials; ideas only | Builders miss their own flaws; 1,000 fixes in two years | ours | asserted |
| S26 | [Karri Saarinen's 10 rules](https://www.figma.com/blog/karri-saarinens-10-rules-for-crafting-products-that-stand-out/) | Karri Saarinen, 2025-03-18 | 2026-12-20, part | Figma terms; no licence seen; ideas only | Spec is the floor; no handoffs | ours | asserted |
| S27 | [Craft and beauty](https://stripe.com/sessions/2024/craft-and-beauty-the-business-value-of-form-in-function) | Katie Dill and others, 2024 | 2026-12-20, part | not checked; ideas only | Use the product end to end and log friction | ours | asserted |
| S28 | [frontend-design skill](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md) | Anthropic, undated | 2026-12-20, part | Apache-2.0 | Plan reviewed against generic defaults before code | ours | rule |
| S29 | [Katie Dill interview](https://www.lennysnewsletter.com/p/katie-dill) | Lenny's Newsletter, undated | 2026-12-20, refused | Substack publication, person-only by our list | nothing | none | none |
