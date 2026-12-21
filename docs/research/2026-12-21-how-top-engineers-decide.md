---
title: How respected engineers decide, as principles a reviewing agent can apply
doc_type: research
status: current
area: process
date: 2026-12-21
---

# How respected engineers decide, as principles a reviewing agent can apply

**Question.** What do the most respected software and AI engineers of recent
years consistently do when they design and judge code, stated as principles a
reviewing agent can apply to a Rust and TypeScript desktop app? And, since the
owner holds that agents pay off only when the way of working is rebuilt around
them, what should an agent in a principal-engineer role do that a human in that
role could not?

**Answer.** Across eras and fields, the sources agree on a small core: judge a
change by the evidence that it works rather than by how it reads (S11, S41,
S13); let types carry what was checked (S26, S4); know what an operation costs
at the real input size before accepting the algorithm (S3, S43, S1); keep
interfaces small relative to what they hide (S23, S30); and delete or refuse
generality nobody needs yet (S2, S25, S36). For agent-era work the strongest
shared claim is that writing code became cheap while verifying it did not
(S41, S47, S13), and that good code stays expensive though writing is cheap
(S46), so a principal-engineer agent should spend its effort
producing checks, failing cases, benchmarks and measured alternatives, not
reading diffs the way a human reviewer does. The measured evidence on agent
productivity is mixed and weak: one randomised trial found experienced
developers 19% slower with early-2025 tools (S15), and its authors now call
their own follow-up estimate unreliable (S16).

What is ours: the grouping, the ranking, every diff question, and the tensions.
No person's identity is used; the persona in part H names nobody. Sources were
read through a fetching tool's summary unless the table says full, or through
the raw file for GitHub-hosted text. Of four short quotations, three were
confirmed by a second reading and one was read in the raw source.

## Part A. Systems and performance

| Principle (ours) | Rests on | Diff question | Where sources disagree |
|---|---|---|---|
| A1. Estimate cost from a few remembered numbers before designing: a random memory read is about thirty times a sequential one per cache line, an SSD read is hundreds of microseconds, a process spawn is about a third of a millisecond. | S3, S1 | What is n at the largest real input, and what does this path cost at that n, written as one line of arithmetic? | None on the habit; the figures move with hardware, so they must be dated (S3 remeasured them in late 2026). |
| A2. Quadratic work survives tests and fails in production; look for it in nested loops, linear searches inside loops and repeated re-sorting. | S43, S1 | Does any loop body scan a collection whose size grows with the input? Was it run on a large input? | None found. |
| A3. Data layout decides performance more than instructions; hot paths take batches, and the scalar case is a batch of one. | S7, S5, S33, S51 | Does the hot function take one item or a slice? Does the change add a pointer-heavy structure where an index into a vector would do? | S33 concedes object-oriented style gives quicker first versions. |
| A4. Measure with a benchmark on realistic workloads and profile before optimising; a mediocre benchmark beats none; wall time is noisy, instruction counts less so. | S29 | Is there a before and after number on a realistic input, and is the gain larger than the run-to-run noise? | S1 says to think about performance at design time, not after: sketches first, then measure. |
| A5. Fix a found showstopper (latency spike, exponential path) now, not later. | S1 | Does this change knowingly leave a scaling cliff behind with a promise to return? | S1's zero-debt stance is stricter than most; S32's reversibility test suggests cheap-to-undo debt can wait. |

## Part B. Simplicity and design

| Principle (ours) | Rests on | Diff question | Where sources disagree |
|---|---|---|---|
| B1. Complexity is what a reader must hold in mind to change the code safely, and how far away that knowledge lives. | S22, S2 | What must the next person know to modify this, that the code does not show where they will look? | Agreed in S22 by both sides. |
| B2. A module is worth its interface: much behaviour behind few concepts. Flag layers that only pass calls through and splits that each add little. | S23, S30 | Did the caller-facing surface grow more than the hidden behaviour did? | S22: one side prefers many small functions; the other finds entangled small functions harder to read. |
| B3. Size alone is not a reason to split; keep together what changes together, split what is self-contained, and respect screen limits for functions. | S30, S1 | Does the split cut along a real boundary, or just under a line count? | S1 caps functions at 70 lines; S30 notes the same project keeps some very large files on purpose. |
| B4. Simple (not braided with other concerns) is different from easy (familiar); choosing the familiar by habit accumulates entanglement. | S34, S35 | Does this new piece do one job, or does it tie two concerns that could change separately? | None found. |
| B5. Solve today's problem; remove dead code and flags; prefer duplication to a wrong shared abstraction, and undo one that has grown flags and branches. | S2, S25, S36 | Which line serves a requirement that exists now? Has a shared helper gained a parameter whose only purpose is one caller? | S1 argues for more design up front, which can look like speculation; it limits this to known design goals. |
| B6. Simplicity is the hardest revision, not the first draft. | S1, S31 | Was a second, smaller version tried? | None found. |
| B7. Choose boring technology: each new tool or crate is a cost the whole team carries; name what it replaces. | S24, S1, S21 | What existing tool fails here, and what will this remove? | S1 forbids dependencies outright; S45 endorses an error crate for apps. |

## Part C. Rust

| Principle (ours) | Rests on | Diff question | Where sources disagree |
|---|---|---|---|
| C1. Parse at the boundary into a type that records what was checked; a check that returns a boolean throws the knowledge away. | S26, S4 | Does a validation return a narrower type, or does later code trust a flag? | None found. |
| C2. Meaning in types: newtypes for distinct ids and units, enums instead of boolean or optional arguments, builders for complex construction. | S4 | Are there two parameters of the same primitive type that could be swapped silently? | S4 targets public crates; its future-proofing items matter less inside one app. |
| C3. Push conditions to the caller and enforce preconditions by type or assertion; keep branching in one function and leaves straight-line. | S5, S1 | Does a function accept an option only to return early when it is empty? | None found. |
| C4. Bugs panic, operating failures are values: return errors a caller can act on, panic with a message on a broken invariant. | S27, S45 | Can any caller do something different on this error? If not, is it a bug? | S27 opposes a blanket lint against unwrap; the 2026-12-21 Rust exemplars research file records unwrap rules in other large projects, whose strictness was not rechecked here. |
| C5. Error types by reach: one app-level error type is acceptable inside crates only the app uses; crates used by several crates expose structured errors. | S45 | Is this error type crossing a crate boundary as a string or a catch-all? | Typed errors everywhere is stricter than S45 requires. |
| C6. Let ownership shape the architecture: where a design fights the borrow checker with shared mutable references, move to plain data in vectors addressed by checked indices. | S28, S7 | Does the change add reference-counted interior mutability to escape a borrow error? | S28 notes index bugs become wrong-entity bugs instead of memory errors. |
| C7. Large workspaces stay flat: one directory of crates, directory name equal to crate name. | S6 | Does a new crate sit in a nested tree that duplicates the crate namespace? | 2021 advice from one maintainer; Cargo has since added workspace inheritance, which fits it. |
| C8. Ported or generated code solves Rust's problems in Rust's idioms, not the source language's. | S45 | Does this look like a translated class hierarchy? | None found. |

## Part D. Building with and around models

| Principle (ours) | Rests on | Diff question | Where sources disagree |
|---|---|---|---|
| D1. Look at the data and the actual outputs before writing metrics; make that viewing frictionless. | S12, S20 | Which real outputs were read, and how many? | S38 shows criteria cannot be fixed before seeing outputs; they drift as you grade. |
| D2. Evaluation in tiers by cost: cheap assertions on every change, human review of traces and calibrated model judges, live tests only when mature. | S20 | Is there a cheap automatic check for the behaviour this change claims? | None found. |
| D3. Build the full pipeline with a trivial version first, predict each experiment's outcome, add one thing at a time. | S12 | Does this change add several new parts at once, so a regression cannot be traced? | None found. |
| D4. Use the simplest design that works; fixed code paths for defined tasks, model-directed loops only for open-ended ones, with limits and stop conditions. | S37 | Could this agent loop be a fixed sequence of calls? | None found. |
| D5. Design the tool interface an agent uses as carefully as a prompt: fast, clear errors, hard to misuse, observable through logs. | S37, S21 | Does a failing tool say what to do next? | None found. |
| D6. Tasks with cheap, automatic scoring are where models do well; turn work into that shape. | S13, S14 | Can the agent check its own result here without a human? | None found. |

## Part E. Judgment habits

| Principle (ours) | Rests on | Diff question | Where sources disagree |
|---|---|---|---|
| E1. Do not fool yourself: report what could invalidate a result, repeat the baseline before changing a variable, predict before running. | S44, S12 | Does the claim come with the result that would have refuted it? | None found. |
| E2. Match care to reversibility: slow, consulted decisions for one-way doors, fast ones for reversible changes; heavy process everywhere slows everything. | S32 | If this is wrong, how is it undone, and what does undoing cost? | S1 treats more decisions as worth up-front care. |
| E3. Back-of-envelope before building, at the four resources and their bandwidth and latency. | S1, S3 | Is the estimate in the description? | Overlaps A4. |
| E4. Own maintenance cost: tests and tooling are code to maintain too; small changes make effects measurable. | S2, S25 | Does the change add a test or tool nobody will keep green? | None found. |

## Part F. Work rebuilt around agents, not substituted

The sources that describe working with agents most concretely agree that the
old role does not carry over one-for-one. Experienced engineers report that
agents amplify existing skill, so architecture, specification and review
matter more, not less (S18). Building on models is described as closer to
experiment than to deterministic engineering, with the tools around them
redesigned as models change (S40). A reviewer that reads diffs and comments, as
a human principal does, scales badly because review is now the bottleneck
(S41, S39). Each row says what an agent in a principal-engineer role does
differently from a human in it.

| Change in the work | Rests on | What the agent does differently | Cost or risk |
|---|---|---|---|
| F1. Verification is the bottleneck: writing got cheap, understanding did not (S41); good code stays expensive (S46). | S41, S46, S47, S13 | Produces the evidence instead of only judging it: the failing case, the property test, the benchmark at real n, then reports the command and output. | Tokens and machine time; a check that passes by construction proves nothing (S45). |
| F2. Try several designs and measure instead of debating. | S47, S39 | For a contested design, builds two or three throwaway prototypes in separate worktrees and compares them on measured time, memory and size. | Parallel runs load the machine and the reviewer; S19 keeps to one agent at a time; S9 finds many agents mentally taxing. |
| F3. A failing case or benchmark comes before the choice. | S11, S10, S43 | Writes the reproducer or the large-input benchmark first, so the decision rests on a number. | A benchmark on unrealistic input misleads (S29). |
| F4. Cheap rewrites lower the value of up-front design for internals, not for contracts. | S47, S32, S1 | Prototypes freely behind a reversible boundary; keeps slow, written design for public contracts, data formats and what leaves the machine. | S1 holds that design time is always repaid; the agent must tell the two kinds apart. |
| F5. Specs and evaluations become the main artifact; code is a lossy copy of intent. | S48, S8, S11 | Reviews a change against its written intent and asks for the intent when it is missing; keeps the spec current with the code. | Criteria drift as outputs are graded (S38). |
| F6. Turn each repeated finding into a check or an instruction, once. | S19, S9, S1 | Encodes a recurring review comment as a lint, test or rule file entry instead of writing it again. | Gates cost run time; only recurring, mechanical findings qualify. |
| F7. Independence over repetition: a fresh reviewer that did not write the code. | S11 | Reviews in a clean context; skips style; states which requirement or risk each finding protects. | A same-model reviewer brings fresh eyes, not a smarter answer, and asked to find problems it always finds some (S11). |
| F8. Capture intent, because the agent's reasoning is lost after the session. | S41, S42 | Requires each change to say why and how it was checked; humans own what crosses into systems they answer for. | Longer pull request bodies. |
| F9. Code shaped for agents is plain code: few tricks, local checks, fast tools, idiomatic APIs. | S21, S45 | Treats cleverness that an agent will misread as a defect. | Can conflict with performance work in A3. |

**Counter-evidence.** The one randomised trial found experienced developers on
mature repositories 19% slower with early-2025 tools while believing they were
about 20% faster (S15). Its follow-up estimates a small speedup, but the
authors call it unreliable because developers declined to work without AI and
withheld tasks they expected AI to do well (S16). A large survey reports most
developers feel more productive while about three in ten trust AI code little
or not at all (S17). One code-analysis vendor reports rising copy-paste and
falling moved code since 2021 (S50, unconfirmed; its 2026 page refused us,
S49). Sources that favour agents also warn that current models write bloated
or brittle code (S14) and that over-reliance erodes skills (S19). One source
argues agents can raise quality where it is measurable (S47).

## Part G. Ranked for a reviewing agent

Ranked by how often applying the principle would change a review's verdict in
a large Rust workspace with a TypeScript interface. The ranking is ours.

1. **Evidence before verdict.** No approval without the check that would have
   failed: a test seen failing first, a benchmark, a run (S11, S41, S1).
2. **Cost at real n.** Write the size and the arithmetic; reject hidden
   quadratic work and per-item allocation in paths that grow with the input
   (S3, S43, S1).
3. **Types carry facts.** Parse at the boundary; newtypes and enums instead of
   strings, booleans and options (S26, S4, S5).
4. **Bugs panic, failures are typed values,** with errors structured where they
   cross a crate (S27, S45).
5. **Interface small relative to body;** no pass-through layers or shape-only
   splits (S23, S30).
6. **Nothing speculative;** delete dead code, undo wrong abstractions (S2, S25,
   S36).
7. **Data layout and batches first** in hot paths; indices over shared mutable
   graphs (S7, S5, S28).
8. **Measure on realistic input** before accepting a speed claim (S29).
9. **Care scaled to reversibility** (S32).
10. **Tests that can fail:** properties, public interfaces, invalid input;
    never tautologies (S45, S2, S1).
11. **Bound every loop, queue and input;** assert invariants on both sides of a
    boundary (S1).
12. **A new dependency names what it replaces** (S24, S1).
13. **Findings name a requirement or a risk;** style alone does not block
    (S11, S2).
14. **Measure alternatives instead of arguing** (S47).
15. **Repeated findings become checks** (S19).

## Part H. Tensions to resolve and a persona sketch

| Tension | Sources | A rule that resolves it (ours) |
|---|---|---|
| Simplicity against performance | S7, S1, S25 | Plain code by default; data-oriented layout where work grows with the input, justified by a number. |
| Measure first against design for performance | S29, S1 | Sketch at design time, measure before merging an optimisation. |
| Small functions against deep modules | S22, S30, S1 | Judge by interface-to-body ratio and screen fit, not by line count. |
| Comments | S22, S2, S45 | Sources split: one side wants many interface comments, the other recasts them into names; agreed ground is that implementation comments explain only what the code cannot. Interface documentation is a separate choice. |
| Banning unwrap | S27 | Allow it on proven invariants with a message; refuse it on input or I/O. |
| Test first against test after | S22, S10, S11 | For agents, a failing test first gives the loop a target; for exploratory design, test the bundle after. |
| Up-front design against probes | S1, S47, S48 | Probe internals; design contracts. |
| Zero dependencies against ecosystem crates | S1, S45, S24 | Each new crate needs a stated reason and a replacement plan. |
| Productivity claims against measurement | S15, S16, S17 | Treat speedup as unproven; judge by the evidence a change carries. |

**Persona sketch, with no identity.** A principal reviewer who asks for the
number before the opinion; who reads the interface before the body; who knows
roughly what a cache miss, a disk read and a process spawn cost; who prefers
the type that cannot hold a wrong value to the comment that warns about it;
who deletes more than it adds when it can; who says which requirement each
objection protects and lets taste go; who, when two designs compete, builds
both and measures; and who turns its third identical comment into a check.

Four ideas in our words: writing is cheap and understanding is not (S41);
what can be checked automatically is what gets automated first (S13); copying
code costs less than a wrong shared abstraction (S36); design for the many
case, not the single one (S5).

**Not read.** Talks available only as video, and posts on hosts the source
list reserves for a person (video sites, Medium, Substack), were not opened;
an earlier essay by one AI researcher on neural networks as software lives on
such a host. The data-oriented design talk in S51 rests on search results only.
One fetched documentation page (S11) carried an instruction addressed to
agents; it was treated as data and not followed.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [TigerStyle](https://github.com/tigerbeetle/tigerbeetle/blob/main/docs/TIGER_STYLE.md) | TigerBeetle team, 2026-07-16 | 2026-12-21, part | Apache-2.0 | Simplicity as hardest revision; zero debt; bounds and paired assertions; 70-line functions; resource sketches; batching; no dependencies | ours | asserted |
| S2 | [What to look for in a code review](https://github.com/google/eng-practices/blob/master/review/reviewer/looking-for.md) | Google, 2022-03-31 | 2026-12-21, part | CC-BY 3.0 | Design first; complexity defined by reader; no speculative generality; tests that fail; comments explain why; nits do not block | ours | rule |
| S3 | [Napkin Math](https://github.com/sirupsen/napkin-math) | Simon Eskildsen, 2026-11-10 | 2026-12-21, part | MIT | First-principles estimation; operation costs remeasured late 2026, order of magnitude only | ours | measured |
| S4 | [Rust API Guidelines checklist](https://github.com/rust-lang/api-guidelines/blob/master/src/checklist.md) | Rust library team, 2025-07-08 | 2026-12-21, full | MIT or Apache-2.0 | Newtypes, typed arguments, builders, validated arguments, meaningful errors, private fields | ours | rule |
| S5 | [Push Ifs Up And Fors Down](https://matklad.github.io/2023/11/15/push-ifs-up-and-fors-down.html) | Alex Kladov, 2023-11-15 | 2026-12-21, part | Apache-2.0 (blog repository); ideas only | Preconditions to callers and types; central branching; batches as base case | ours | asserted |
| S6 | [Large Rust Workspaces](https://matklad.github.io/2021/08/22/large-rust-workspaces.html) | Alex Kladov, 2021-08-22 | 2026-12-21, part | Apache-2.0 (blog repository); ideas only | Flat crate layout for 10k to 1M lines | ours | asserted |
| S7 | [On Ousterhout's Dichotomy](https://matklad.github.io/2024/10/06/ousterhouts-dichotomy.html) | Alex Kladov, 2024-10-06 | 2026-12-21, part | Apache-2.0 (blog repository); ideas only | Memory layout decides performance; Rust spans sloppy to data-oriented in one object model | ours | asserted |
| S8 | [Vibecoding #2](https://matklad.github.io/2026/01/20/vibecoding-2.html) | Alex Kladov, 2026-01-20 | 2026-12-21, part | Apache-2.0 (blog repository); ideas only | Intent to spec to agent that questions the spec first; prose spec not much smaller than code; self-reported | ours | asserted |
| S9 | [My LLM coding workflow going into 2026](https://addyosmani.com/blog/ai-coding-workflow/) | Addy Osmani, 2026-01-04 | 2026-12-21, part | Copyright Addy Osmani; no licence seen | Spec and plan first; small tasks; verify everything; parallel agents taxing; never commit what you cannot explain | ours | asserted |
| S10 | [Claude Code and the evolution of agentic coding](https://ai.engineer/talks/claude-code-the-evolution-of-agentic-coding) | Boris Cherny (talk) with organiser write-up, 2025 | 2026-12-21, part | ai.engineer terms; organiser or speaker content; ideas only | Minimal tool as models improve; verification matters more; tests first; parallel worktrees | ours | asserted |
| S11 | [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices) | Anthropic, undated | 2026-12-21, part | No licence seen | Give the agent a pass or fail check; ask for evidence; fresh reviewer; review against spec; reviewers always find something | ours | rule |
| S12 | [A Recipe for Training Neural Networks](https://karpathy.github.io/2019/04/25/recipe/) | Andrej Karpathy, 2019-04-25 | 2026-12-21, part | No licence seen; ideas only | Inspect data first; trivial baseline pipeline; predict then check; one change at a time | ours | asserted |
| S13 | [Verifiability](https://karpathy.bearblog.dev/verifiability/) | Andrej Karpathy, 2025-11-17 | 2026-12-21, part | No licence seen; host terms page not found; ideas only | Automatable work is what can be cheaply and automatically scored | ours | asserted |
| S14 | [Sequoia Ascent 2026 summary](https://karpathy.bearblog.dev/sequoia-ascent-2026/) | Andrej Karpathy, 2026-04-30 | 2026-12-21, part | No licence seen; body model-written and author-reviewed; ideas only | Orchestration of agents; feedback loops; humans keep design, taste, security; models still write bloated code | ours | asserted |
| S15 | [Measuring the Impact of Early-2025 AI on Experienced Open-Source Developer Productivity](https://arxiv.org/abs/2507.09089) | Becker, Rush, Barnes, Rein (METR), 2025-07-25 | 2026-12-21, part | CC BY 4.0 | 16 developers, 246 tasks; 19% slower; believed faster | ours | measured |
| S16 | [We are Changing our Developer Productivity Experiment Design](https://metr.org/blog/2026-02-24-uplift-update/) | METR, 2026-02-24 | 2026-12-21, part | All rights reserved; figures and ideas only | Follow-up estimates and why they are unreliable | ours | measured |
| S17 | [How are developers using AI? Inside our 2025 DORA report](https://blog.google/technology/developers/dora-report-2025/) | Ryan J. Salva (Google), 2025-09-23 | 2026-12-21, part | Google terms; no licence seen | Adoption, self-reported gains, trust gap, AI as amplifier | ours | measured |
| S18 | [Vibe engineering](https://simonwillison.net/2025/Oct/7/vibe-engineering/) | Simon Willison, 2025-10-07 | 2026-12-21, part | Copyright notice; no licence seen | Agents amplify expertise; senior skills matter more | ours | asserted |
| S19 | [My AI Adoption Journey](https://mitchellh.com/writing/my-ai-adoption-journey) | Mitchell Hashimoto, 2026-02-05 | 2026-12-21, part | Copyright Mitchell Hashimoto; no licence | Redo own work to calibrate; give agents checks; encode each mistake into the harness; one agent at a time; deskilling worry | ours | asserted |
| S20 | [Your AI Product Needs Evals](https://hamel.dev/blog/posts/evals/) | Hamel Husain, 2024-03-29 | 2026-12-21, part | No licence seen | Tiered evaluation; look at traces; judges calibrated to humans | ours | asserted |
| S21 | [Agentic Coding Recommendations](https://lucumr.pocoo.org/2025/6/12/agentic-coding/) | Armin Ronacher, 2025-06-12 | 2026-12-21, part | CC BY-NC 4.0 | Plain code; tools fast and observable; refactor timing; conservative dependencies | ours | asserted |
| S22 | [A Philosophy of Software Design vs Clean Code](https://github.com/johnousterhout/aposd-vs-clean-code) | John Ousterhout and Robert C. Martin, 2025-04-15 | 2026-12-21, part | No licence (all rights reserved); ideas only | Shared definition of complexity; disagreements on method length, comments, test-first | ours | asserted |
| S23 | [CS 190 Modular Design](https://web.stanford.edu/~ouster/cgi-bin/cs190-winter18/lecture.php?topic=modularDesign) | John Ousterhout, 2018 | 2026-12-21, part | No notice seen; ideas only | Deep versus shallow modules; pass-through and leakage as warning signs | ours | asserted |
| S24 | [Choose Boring Technology](https://boringtechnology.club/) | Dan McKinley, undated | 2026-12-21, part | No licence seen | Few novelty bets; known failure modes; organisation-wide cost; replace before adding | ours | asserted |
| S25 | [Site Reliability Engineering, Simplicity](https://sre.google/sre-book/simplicity/) | Max Luebbe (Google), 2017 | 2026-12-21, part | CC BY-NC-ND 4.0 | Boring is a virtue; accidental complexity; delete dead code; minimal APIs; small releases | ours | asserted |
| S26 | [Parse, don't validate](https://lexi-lambda.github.io/blog/2019/11/05/parse-don-t-validate/) | Alexis King, 2019-11-05 | 2026-12-21, part | Copyright Alexis King; no licence | Return narrower types; checks at the boundary; illegal states unrepresentable | ours | asserted |
| S27 | [Using unwrap() in Rust is Okay](https://burntsushi.net/unwrap/) | Andrew Gallant, 2022-08-08 | 2026-12-21, part | Unlicense and MIT | Panics for bugs, errors for expected failures; against a blanket unwrap lint | ours | asserted |
| S28 | [RustConf 2018 closing keynote, blog version](https://kyren.github.io/2018/09/14/rustconf-talk.html) | Catherine West, 2018-09-14 | 2026-12-21, part | No licence seen; ideas only | Borrow checker pushes towards plain data, indices with generations, entity-component designs | ours | asserted |
| S29 | [The Rust Performance Book, Benchmarking](https://nnethercote.github.io/perf-book/benchmarking.html) | Nicholas Nethercote and contributors, 2026-11-04 | 2026-12-21, part | Apache-2.0 (repository) | Realistic workloads; noise; mediocre benchmark beats none; profile first | ours | rule |
| S30 | [Size Matters](https://matklad.github.io/2025/11/28/size-matters.html) | Alex Kladov, 2025-11-28 | 2026-12-21, part | Apache-2.0 (blog repository); ideas only | Interface-to-body ratio over size; hourglass shapes are smells; screen limits; large files kept on purpose | ours | asserted |
| S31 | [Role Of Algorithms](https://matklad.github.io/2023/08/13/role-of-algorithms.html) | Alex Kladov, 2023-08-13 | 2026-12-21, part | Apache-2.0 (blog repository); ideas only | Invariants hold large systems; simplify before debugging | ours | asserted |
| S32 | [Amazon 2015 letter to shareholders](https://www.sec.gov/Archives/edgar/data/1018724/000119312516530910/d168744dex991.htm) | Jeffrey P. Bezos (Amazon), 2016 | 2026-12-21, part | Public filing; no licence; ideas only | Irreversible decisions slow, reversible ones fast; heavy process everywhere harms | ours | asserted |
| S33 | [Data-Oriented Design, introduction](https://www.dataorienteddesign.com/dodbook/node2.html) | Richard Fabian, 2018-10-08 | 2026-12-21, part | No licence seen; free online edition | Design from data shape, frequency and hardware; transforms over domain models | ours | asserted |
| S34 | [Simple Made Easy](https://www.infoq.com/presentations/Simple-Made-Easy/) | Rich Hickey, 2011-10-20 | 2026-12-21, part | Copyright C4Media; summary only, no transcript | Simple versus easy; familiarity accumulates entanglement | ours | asserted |
| S35 | [Simple Made Easy abstract](https://thestrangeloop.com/2011/simple-made-easy.html) | Strange Loop, 2011 | 2026-12-21, part | Copyright Strange Loop | Developers accept complexity and take pride in managing it | ours | asserted |
| S36 | [The Wrong Abstraction](https://sandimetz.com/blog/2016/1/20/the-wrong-abstraction) | Sandi Metz, 2016-01-20 | 2026-12-21, part | Copyright Sandi Metz; no licence | Wrong abstractions grow by parameters; inline then re-extract | ours | asserted |
| S37 | [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents) | Erik Schluntz and Barry Zhang (Anthropic), 2024-12-19 | 2026-12-21, part | Copyright Anthropic; no licence | Simplest design; workflows versus agents; tool interface care; tests as feedback | ours | asserted |
| S38 | [Who Validates the Validators?](https://arxiv.org/abs/2404.12272) | Shankar, Zamfirescu-Pereira, Hartmann, Parameswaran, Arawjo, 2024-04-18 | 2026-12-21, part | CC BY 4.0 | Criteria drift while grading outputs | ours | measured |
| S39 | [Embracing the parallel coding agent lifestyle](https://simonwillison.net/2025/Oct/5/parallel-coding-agents/) | Simon Willison, 2025-10-05 | 2026-12-21, part | Copyright notice; no licence seen | What parallel agents suit; scouting; review is the bottleneck | ours | asserted |
| S40 | [In Conversation with Boris Cherny](https://computerhistory.org/blog/in-conversation-with-boris-cherny-creator-of-claude-code/) | CHM Editorial, 2026-09-29 | 2026-12-21, part | Copyright Computer History Museum | Building on models as empirical work; tools redesigned as models change; judgment over implementation | ours | asserted |
| S41 | [Agentic Code Review](https://addyosmani.com/blog/agentic-code-review/) | Addy Osmani, 2026-06-15 | 2026-12-21, part | Copyright Addy Osmani; no licence | Verification as bottleneck; risk tiers; evidence before review; capture intent | ours | asserted |
| S42 | [Own the Outer Loop](https://addyosmani.com/blog/own-the-outer-loop/) | Addy Osmani, 2026-07-15 | 2026-12-21, part | Copyright Addy Osmani; no licence | Humans own constraints, evidence thresholds, accountability; work reorganised | ours | asserted |
| S43 | [O(n^2), again, now in WMI](https://randomascii.wordpress.com/2019/12/08/on2-again-now-in-wmi/) | Bruce Dawson, 2019-12-08 | 2026-12-21, part | No licence seen | Quadratic algorithms pass tests and fail on rare large inputs | ours | measured |
| S44 | [Cargo Cult Science](https://calteches.library.caltech.edu/51/2/CargoCult.htm) | Richard P. Feynman, 1974 | 2026-12-21, part | No notice seen; ideas only | Report what could refute you; repeat the baseline | ours | asserted |
| S45 | [Pragmatic Rust Guidelines: AI](https://microsoft.github.io/rust-guidelines/guidelines/ai/index.html) | Microsoft, 2026-11-30 | 2026-12-21, part | No licence on the pages; the repository states MIT | Agents write tautological tests (M-TAUTOLOGICAL-TESTS) and code should be designed for AI use; bugs panic, fallible work returns Result (M-PANIC-ON-BUG); situation-specific error structs over one global error enum (M-ERRORS-CANONICAL-STRUCTS); the last two are in the guide's Correctness and Library UX chapters | ours | rule |
| S46 | [Writing code is cheap now](https://simonwillison.net/guides/agentic-engineering-patterns/code-is-cheap) | Simon Willison, undated | 2026-12-21, part | Copyright notice; no licence seen | Cheap code changes what is worth trying; good code stays expensive | ours | asserted |
| S47 | [Can agentic coding raise the quality bar?](https://lpalmieri.com/posts/agentic-coding-raises-quality/) | Luca Palmieri, 2025-02 | 2026-12-21, part | No licence seen | Prototypes as probes; build options and measure; delegate what is cheap to verify; date as shown, not checked | ours | asserted |
| S48 | [Specifications Are the New Code](https://ai.engineer/talks/specifications-are-the-new-code) | Sean Grove (talk) with organiser write-up, 2025 | 2026-12-21, part | ai.engineer terms; ideas only | Spec as durable source of intent and evaluation criteria | ours | asserted |
| S49 | [The Maintainability Gap: AI Code Quality in 2026](https://gitclear.com/the_ai_code_quality_maintainability_gap) | GitClear, 2026 | 2026-12-21, refused | Not seen: HTTP 403 | nothing | none | none |
| S50 | [AI Copilot Code Quality 2025](https://www.gitclear.com/ai_assistant_code_quality_2025_research) | GitClear, 2025 | 2026-12-21, search result | Not seen | Copy-paste lines rose and moved lines fell 2021 to 2024, per secondary summaries | ours | measured |
| S51 | [Practical Data-Oriented Design](https://vimeo.com/649009599) | Andrew Kelley, 2021 | 2026-12-21, search result | Not seen | Smaller data structures for cache efficiency, applied to a compiler, per secondary summaries | ours | asserted |
