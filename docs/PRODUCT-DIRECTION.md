---
title: PRODUCT DIRECTION — The map you and your AI agent keep
doc_type: authority
status: current
area: product
---

# PRODUCT DIRECTION — The map you and your AI agent keep

> **[v15 A map that points the way and grows with its user, 2026-12-25]** Atlas
> is a map, as its name says, and a map shows people and their AI agents which
> way to go. For a place in the product it says what the place is for, where not
> to go (its limits and what was already decided) and where to ask. Programming
> languages will soon be a layer that few people look at, so the map speaks in
> what the product does and why, and code stays the evidence under it. Every
> feature works with the others without a seam: the map starts a task, Harness
> gives the agent its rules, Review brings the result back to the map, for one
> project and for several at once. Atlas should feel like a magic tool that
> grows stronger with use, the way an AI model grows by learning: it improves
> itself and fits itself to its user. What it learns is lines a person can read,
> measure and take back, on the map and in the harness; no model is trained.
> Atlas takes care of things by itself, in fact and not only in image. As an ADE
> it has depth and is not simplistic, and its inner work runs more and more
> automatically, in time with a local model built in. v15
> keeps v14's category and words, v13's split between facts and intent and v12's
> measure of value. It changes what the map is for, from telling what is there
> to pointing the way, and replaces the thesis's repeated entry. What is true
> today, what comes next and what is hope: [Today, next and
> hope](#today-next-and-hope-v15).

> **[v14 Brand: the map you and your AI agent keep, 2026-12-20]** Atlas is a
> desktop app for work people hand to AI agents. The person and their agent
> keep one Markdown map together, of their code (a Code folder) or of a
> customer's organization (an FDE folder), and every line on it says what it
> rests on. Every first screen opens on the moment after an agent's run.
> 'Local-first' is no longer a public label; its facts are said plainly.
> 'Codebase ontology' names the Code folder; 'ADE' (agentic development
> environment) names the category, spelled out once above the Overview's headline and once in the
> README (since 2026-12-28), never part of the product's name. v14 supersedes
> the category of v11 and v12; v12's measure of value and v13's direction
> stand. Words and surfaces: [the brand spec](specs/2026-12-20-brand-the-map-you-and-your-agent-keep.md).

> **[v13 Agents verify facts; people set intent, 2026-12-19]** Atlas is
> designed for a future in which agents do almost all development work. A
> producing agent never verifies its own work, but the verifier need not be a
> person: an independent agent (a fresh session, another model, or a subagent
> the conversation spawns) costs seconds where a person costs attention, so the
> separation becomes cheap to keep. A question the code can answer, such as
> whether a description still matches its code, goes to an independent agent
> verifier. Only a question the code cannot answer reaches the person, in one
> place of its own: what to build and why, which trade-off to make, whether to
> take an action that cannot be undone or leaves the computer, and what
> verification could not settle. Autonomy is a dial moved by measurement, fixed
> neither to today's models nor to an imagined future: a class of work becomes
> autonomous once its measured accuracy holds, and an error returns it to the
> person automatically, so the autonomous range widens as models improve
> without redesigning the product. Atlas also raises a codebase's
> verifiability over time, because autonomy grows with what can be checked.
> Work no person approved stays visible, recorded and reversible. v13
> supersedes v10's "humans make final judgments" and the thesis's human
> acceptance step below; v11's category and v12's measure of value stand.

> **[v12 Human value and repeated work, 2026-09-13]** Atlas helps people keep
> understanding and judging their system as AI agents change its code. It remains
> a local-first codebase ontology workbench: one reviewable Markdown meaning
> layer shared by people and agents. The product is successful when that meaning
> improves a real decision and survives into the next task, not when the graph
> is full or the owner feels reassured without evidence.

## The Atlas product thesis

This is the working product model for Atlas contributors and its PO specialists.
Evaluate proposed work against it, and challenge it when evidence contradicts
it. It is not a universal framework for unrelated products or proof that these
outcomes are already achieved.

**The person and moment.** A developer or system owner delegates a change, then
needs to know what the agent understood, what changed, what remains uncertain,
and whether to intervene. They should not have to reconstruct the whole system
from a file list, nor rely on the producing agent's summary: an independent
verifier, usually another agent, checks the work, and only what it cannot
settle, or what only the person can decide, reaches them (v13).

**The value.** Understanding means explaining the relevant capabilities, rules,
and boundaries. Confidence means distinguishing supported conclusions from
unknowns; finding a reason to withhold confidence is a useful outcome. Control
means setting intent and the autonomy policy, and being able to inspect
evidence, challenge, correct, reject, or defer any meaning, without being asked
to approve each one. Convenience reduces the effort needed to do these things; it
does not replace them. Neither a graph nor an approval button guarantees code
safety.

**The repeated entry (v15).** A task starts from a place on the map: the person
picks where the product should change, and the agent begins with what search in
the code cannot tell it, which is what the place is for, its limits, what was
already decided there and what is still open. This is a hypothesis until a trial
shows it. Finding files is not part of it, because agents already do that well
without the map. The person need not open Atlas for every task. A configured MCP
connection is an interface, not a guarantee that every host calls it or respects
its guidance.

**The human workbench.** Map, Architecture, Library, and Git
help people inspect the meaning and evidence behind a question or
change. Task-bound Meaning Diff is a development direction for comparing
observed code changes, proposed meaning, and accepted meaning. Existing write
review and graph views are foundations; a complete automatic agent-change
review or verified runtime blast radius is not a current product promise.
Exploration and learning remain valid uses, but everyday app opens are not the
definition of repeat value.

**The loop to prove.** Relevant meaning before work → source inspection and code
change → independent agent verification of evidence and meaning → the person
decides intent and what verification could not settle → reuse in the next
independent task. A changed-file list alone cannot prove a
semantic change or its absence. Meaning acceptance, code verification, merge,
and deployment remain separate decisions. Do not generate a proposal merely to
make every task look like learning.

**The loop that learns (v15).** When a person corrects an agent, the correction
is kept where the next task will meet it: on the place it is about, or in the
harness when it holds everywhere. Atlas proposes, the person keeps, later work
shows whether it came back, and one press takes it back. A line Atlas adds never
rewrites one that is there. This does not turn Atlas into a conversation memory:
it keeps a few reviewed lines, not what was said.

**The hardest capability.** Recovering useful meaning from unfamiliar work
repositories is the central risk. README headings, folders, imports, and graph
health are evidence, not business understanding. Source-first investigation of
rules, state transitions, effects, and exceptions is a development priority;
the current constrained construction workflow must be evaluated and improved
before claiming that ability. Transactional backend work is a useful trial
target, not a backend-only product boundary or a claim of support for every
enterprise language. Frontend and external-system responsibilities remain
relevant when they own the behavior in question.

**The distinction to earn.** Git preserves implementation changes, source tools
locate structure, and coding agents can explain their work. Atlas must earn its
place through accumulated, human-reviewable meaning whose conditions, evidence,
uncertainty, and correction history can be reused across tasks and agents.
Meaning acquisition, later-task usefulness, review burden, and retention are
separate measurements. Public copy states current mechanisms and their limits;
development priorities do not become shipped guarantees.

### Today, next and hope (v15)

Read at `e38cc368` on 2026-12-25. A row moves to the left only when the thing named
in its last column has happened.

| Of the direction | Today | Next | Hope | What would move it |
|---|---|---|---|---|
| Several projects at once | One folder is open at a time. Its map may name several projects; nothing leads across folders | The owner's first plan, written on its own, and the base of the rows below: a place, a task and a lesson each belong to a project | A person sees and directs all their projects on one map | That plan names its own measure |
| Points the way | A concept says what it covers, what is not its job and what depends on it. Of this repository's 42 capabilities none names a decision, and 1 of their 79 uncertainty lines is a question | [A task starts from a place](specs/2026-12-25-start-a-task-from-the-map.md) with its limits, decisions and questions | A person says where the product should go, and the way there is already marked | The trial in that spec: agents given the decisions cross them half as often |
| Every feature works with the others | Work names the concepts a task's files belong to and another task on the same concept. Review asks which concepts to look at again. No task can be started from the map | The same place is in the map, the task, its result and Review | Nobody carries a sentence from one screen to another by hand | The owner starts 3 of 10 tasks from the map |
| Grows stronger with use | Harness › Improve learns seven habits that cost tokens or time, writes a note only on Keep, and judges it later | [What a person had to say twice](specs/2026-12-25-learn-from-corrections.md) becomes a line on the place or a note, counted afterwards | A class of small lines applies by itself, shown and undoable, because its record earned it (v13's dial) | 20 proposals of which 19 are kept as they stand and none is taken back in 30 days |
| Takes care of things by itself | A check with no agent runs on the schedule the person set; an agent's round starts when they press Run now. The model Atlas can download itself only finds passages by meaning; one that writes text is a runner the person sets up | The built-in local model has a plan of its own, not written yet | The inner work goes on without being asked, and the person meets results and the questions only they can answer | Each kind of work earns it by its measured accuracy (v13's dial), on an ordinary computer |
| Fits its user | One person's habits per repository | Their corrections; versions of the harness, planned separately | At the start of a task the place, the rules and the model already fit the person and the work | Each part shown to help by itself first |
| Languages become a layer below | A concept's text needs no language. Import evidence is read for TypeScript, JavaScript, Python, Rust and Go | No work planned | The same map outlives a rewrite in another language | A repository that changed its language and kept its map |

**Shown means it works to the end.** Nobody should use Atlas and think "it can't even do this? what is
this?". A row above reaches a screen only when it works to the end for the person it is shown to.
Where Atlas cannot do something, it says so plainly and gives the person a next step. This holds for
every feature, not only the new ones.

**What the measurements forbid us to say.** With the map an agent found 64% of the files a
task needed and 61% without it, at 1.54 times the cost
([experiment](experiments/2026-12-24-does-the-map-help-an-agent-find-files.md)). An agent told to
fill a stale map found all seven missing features and lost 3 to 11 true statements in each run
([experiment](experiments/2026-12-25-agents-fill-a-stale-map.md)). On 32 merges the rule that marks
concepts by exact file found 8 of the 27 that one judge wanted looked at and 11 of the other's 25
([experiment](experiments/2026-12-24-how-often-review-marks-the-right-concept.md)). So no public
sentence says that agents work better with the map, that Atlas learns or that it improves itself.
When a row's last column has happened, a sentence may say what that measurement showed and no more.
"Magic" stays a word of ours; "ADE" is spelled out once above the Overview's headline and once in the README, and stands in search terms; never in a headline and never as "the first". What learns without being looked at can lose what was right,
which is why every line is added, never rewritten, and is shown, counted and undoable.

The
[PO operating system](PRODUCT-OWNER-OPERATING-SYSTEM.md) turns this product model
into a bounded recovery proof using the existing five outcomes. The historical
direction below supplies the retained category and context; v12 governs the
current value emphasis and workflow priorities where wording differs.

> **[v11 Retained codebase category, 2026-08-25] — Ontology Atlas is a
> codebase ontology workbench.** Its plain-language promise is: *understand what
> your codebase builds, why it is structured that way, and what a change will
> affect.* It is neither a general-purpose ontology editor nor a structural code
> index. Product and business meaning remain first-class when they explain the
> product the codebase implements, an implementation boundary, or change impact.
> AI-agent continuity is a benefit of this ontology, not the product category.

> **[v10 Identity, 2026-07-18] — agent-native, human-sovereign (agents write directly, humans make final judgments).** *(v13, 2026-12-19, narrows human sovereignty to intent and what verification cannot settle; independent agents verify the rest.)*
> This product is not a "system *for* agents." It is **a single layer of meaning that humans and AI agents read and edit together**, with agents being formal users just like humans. Here, *meaning layer* refers to the markdown folder where each part of the product's identity, responsibility, and proof are recorded.
> Agents maintain this folder in its latest state and are also the ones who read it most (MCP), while humans make the final judgment on what the correct meaning is — what humans see is ordinary markdown and git diffs, and the original files are on their own disks. These two categories and locations differ. One is a repository only machines read (vector DB · auto extraction), which loses in automation scale competition. The other is a wiki only humans use, which quickly becomes outdated.
> **Marketing copy starts from the friction experienced while using agents, but the product's core remains "a set used together by both."** Every screen must satisfy two things: can agents use it directly (typed facts · redirect text), and can humans read and judge it (plain language · visible priority)?
> The first screen is also split. The public website has an introduction page (the place to bring people in), and the installed app has a first-run screen that opens folders immediately like Obsidian (no marketing copy).

> **[Current Canonical] This document handles product direction, and `docs/DECISIONS.md` handles decision rationale.**
> Earlier product plans are history in Git; they do not indicate current state or execution order.
> **[v9, 2026-07-17]** What the plan at that time defined was four things. ① Split the product into two layers — Layer 1 is core functionality running on your computer, never changing; Layer 2 is Atlas Network (Spec standard · Hub · paid Team Sync created only after demand is confirmed). ② Narrow the primary target to one group: "tech leads of 2-10 person teams." ③ Correct the multiple stakeholders noted in v8 to "those who ask questions after passing the gate." ④ The core differentiator is a feature proving that written content is still valid — catching mismatches between code and docs, placing approval in three stages, and preventing prompt injection. The v2~v8 body of this file is kept for record.

> Written (v2): 2026-05-01
> Decisions captured: the user confirmed **Direction A** (ontology-first) and added **dogfooding + AI-agent partnership** as a new direction.
> This file overlays v2 on top of v1's strategic diagnosis (left in place); **the decisions and the new direction** below are what's current.

---

## TL;DR — first principle in one line (v3, 2026-05-04)

> **Understand what your codebase builds, why it is structured that way, and
> what a change will affect.**

Historical launch framing (v4, 2026-05-18; superseded by v11):

> **A repo-native memory layer for Claude Code, Cursor, and Codex.**
>
> Your AI coding agent forgets your codebase. Give it a local, git-backed
> mental model it can read, query, and maintain through MCP.

- Product name split (v6, 2026-06-03): **Ontology Atlas** is the user-facing
  desktop app / website brand and the release asset identity.
  `ontology-atlas` stays the repository and MCP package name. The
  Tauri bundle product name is `Ontology Atlas`, the bundle identifier is
  `dev.jinan.ontology-atlas`, and DMG filenames use `ontology-atlas_*`.
  The Tauri bundle product name remains the installed app identity users see in
  Finder, Dock, and Launch Services.
- Scope correction (v11, 2026-08-25): **the codebase is the product boundary and
  entry point.** Atlas may model product strategy, policy, ownership, and
  business concepts when they explain what that codebase implements or what a
  change affects. It does not expand into unrelated organizational knowledge or
  a general ontology authoring market.
- Second folder kind (2026-12-04): **an organization folder is a separate kind of folder,
  never a wider codebase ontology.** It holds how a customer's organization runs, as
  claims that each carry who said or saw it, when, and the exact words, and it never
  shares a folder, map, validator or rail with code
  (`docs/records/decisions/2026-12-04-organization-folder-4a783c06-4c9f-445e-aef2-5862f8a8ef05.md`).
  The v11 boundary stands for a codebase folder.
- Primary audience (v8, 2026-06-06): **everyone involved in deciding things about a product or system** — planners, marketers, C-level decision-makers, developers, and AI agents. The developer + AI-agent loop is still the strongest **wedge** — the narrow first entry point that gets a product adopted — because that pair is the one that can actually keep the git-backed source of truth up to date. But the Atlas people look at must let non-developers understand the core of the business or product quickly, without reading source code.
- Everything rests on the `.md` documents, which grow into an ontology. Topology is the current map workbench; tree and Builder are historical ways of looking at those same documents.
- Non-developer stakeholders are **target readers and decision participants**, not an afterthought. The app should show the core domains, capabilities, dependencies, and impact paths clearly enough for planning, marketing, leadership, and engineering discussions.
- Quality bar (v7, 2026-06-05): **Ontology Atlas must feel like a top-tier
  designer-built macOS workbench, not a merely functional graph UI.** Every
  improvement should raise usability, visual finish, action feedback, and motion
  toward Apple/Toss-level craft while preserving restraint, accessibility, and
  local-first trust. Motion is part of the product language only when it
  clarifies state, continuity, or command feedback; decorative animation remains
  out of scope.

Working definition: a codebase ontology here is not just a topology
visualization, generic knowledge base, or source-code index. It is the
executable meaning model of what a codebase builds, why it has its current
boundaries, and what changes can affect, written as five authorable kinds and
the typed frontmatter relations Atlas actually implements. The exact discriminator,
`broader`/`is_a` support boundary, and non-inference contract have one authority:
[`ONTOLOGY-ATLAS-SPEC.md` §2](ONTOLOGY-ATLAS-SPEC.md#2-the-five-authorable-node-kinds-and-reserved-reader-kind).
This direction document decides why the product exists; it does not maintain a
second schema glossary.

### What belongs in a codebase ontology, and what does not

Atlas is **not a developer-only plugin**, **not a raw source-code structure
index**, and **not a general-purpose ontology editor**. It should make the
product implemented by a codebase legible, then let a person or AI agent trace
that meaning down to the implementation that proves it.

The primary artifact is the **business-to-code meaning layer**. People normally
read it in the order project outcome → responsibility domain → observable
capability → implementation element, with `document` nodes preserving the ADR,
policy, runbook, or reference material that explains those concepts. That is a
reading path, not a second kind definition; the normative includes, excludes,
examples, and counterexamples stay in the specification above.

Business concepts are first-class when they are load-bearing: they define the
market/category, operating model, user-visible behavior, policy, ownership,
decision paths, or impact. A CRM's "deal", "pipeline", and "approval" are
useful ontology terms when they help a planner, marketer, C-level decision-maker,
developer, or AI agent understand what the business does and which capabilities
and systems carry it.

Source code structure enters as proof and traceability. A file path by itself is
evidence, not a node. It earns an `element` only when its distinct implementation
role helps answer a product, impact, or verification question. It earns a
`capability` or `domain` only through the independent semantic tests in the
specification; a folder, team, technology, or workflow name never promotes itself.

The product should therefore optimize the loop:

```text
business question -> graph map of domains/capabilities -> implementation and
evidence trace -> human/agent meaning decision -> git-backed ontology update
-> next planning, marketing, leadership, development, or agent task starts with
the same model
```

AST/code-index and source-intelligence tools such as language servers, Serena,
CodeGraph, and built-in search are reference points for the
implementation-evidence side of that loop: parse deterministically, index
locally, answer structural questions without re-reading the repo. Atlas should
learn from those properties without copying implementation: local-first
indexing, stable node identifiers, incremental refresh, query-plan style
narrowing, and impact traversal. Atlas' distinct value is the curated business
and product meaning layer on top: what the organization is trying to do, which
capabilities carry it, which implementation proves it, what changes affect it,
and what a human or AI agent should verify before acting.

The coding-agent promise is not that Atlas replaces source search or stores an
exhaustive symbol graph. Built-in search, grep, language servers, Serena,
CodeGraph, and AST indexes should remain optional structural layers for
definitions, callers, imports, and local code impact. Atlas must work for plain
Claude Code or Codex after only the Atlas MCP server is connected; no
external code index, source-intelligence service, or extra agent plugin may be a
precondition for first value. Source tools are accelerators after the Atlas
meaning packet has narrowed the work. Atlas should tell the agent which
structural question to ask, which capability or domain gives that code meaning,
and which verification path makes the answer safe to use. The ontology should
therefore store meaningful implementation evidence, not every code fact: files,
classes, commands, routes, tests, and MCP tools become `element` nodes only when
they help trace a business/product capability, impact path, or agent handoff.

### Expanded excellence target (2026-06-05)

Ontology Atlas should make ontology feel operational, not academic. The UI must
make the core of a product or project visible at a glance, then let users trace
from business domain to capability to implementation evidence. The graph should
feel fast enough to be used as an everyday query surface, expressive enough to
show ownership, dependency, evidence, and impact, and concrete enough that
planners, marketers, C-level decision-makers, developers, and Claude Code/Codex
can use the same model without asking each other to restate the system.

The practical bar:

1. **Designer-grade interaction** — compact, native-feeling controls, precise
   hover/focus states, clear command feedback, and motion that helps users
   understand what changed.
2. **Ontology-native expression** — every view should show which node, relation,
   slug, or proof handle the user is working with; no generic document-portal
   framing when the graph is the real model.
3. **Graph DB-level proof** — graph queries should expose schema, paths,
   relation checks, blast radius, facets, and result contracts as executable
   evidence, not static explanation.
4. **Agent-operable memory** — the same vault must remain readable and writable
   through MCP for Claude Code, Codex, and Cursor, with post-change validation
   gates that an agent can run before committing.

### Why the developer + agent loop is the first entry point

- The developer already works right next to the source of truth. They can keep
  the implementation evidence current because the code diff and the ontology
  diff sit side by side in the same commit.
- The developer's AI agent does the daily tidying: after a code change it can
  query, validate, propose, and write back into the same `.md` graph.
- That pair is the way in, not the whole audience. Atlas becomes valuable when
  planners, marketers, C-level decision-makers, developers, and AI agents can
  all read the same domains, capabilities, ownership, dependencies, evidence,
  and impact without translating between separate tools.
- What sets this apart from Protégé / Notion / OWL editors is not that the
  ontology is "for developers only". It is that business meaning and code
  evidence sit in one git-backed graph that people actually make decisions from.

### Market framing guardrail (v11)

Lead with the observable outcome in ordinary language:

> Understand what your codebase builds, why it is structured that way, and what
> a change will affect.

`Codebase ontology workbench` is the category explanation. Markdown, Git, MCP,
typed relations, local-first ownership, and human/agent co-authoring are the
proof of how it works. Agent continuity remains an important benefit, but
leading with "memory" makes Atlas sound like a conversation-memory store and
hides the product/implementation meaning that distinguishes it.

### Required product loop

This loop must work before the project is treated as launch-ready:

```text
init -> bootstrap -> agent answers better through MCP -> agent syncs
-> independent agent verifies -> developer settles only what it could not
-> next task benefits
```

The earlier ten-minute first-value target is a historical research goal. Current
priority is verified useful meaning and a later-task decision, with construction
and review cost reported separately. A fast empty model is not first value.

Failure mode: ontology authoring and upkeep consume effort without helping the
person or agent understand, judge, correct, or reuse meaning in actual work.

---

## 1. User decisions, summary

### Decision 1 — Direction A (ontology-first, historical; superseded 2026-07-29)

This records the route framing that was reviewed at the time. The current route
contract is: a plain browser sees the gateway at `/`; the installed app enters the
map/first-run surface; `/topology` is the explicit map address in the app, and any
app address opened in a plain browser shows a page saying Atlas runs in the installed
app (2026-11-27). The retired `/ontology` routes redirect
to current surfaces and do not own separate chrome.

`/` becomes the **ontology hub**:

- First load: tree + ego graph (lifting today's `/ontology` core to the root).
- Topology becomes a sub-view — `/topology` or `/?view=topology`.
- Users immediately understand "this is where I organize my domain knowledge."

User quote:

> "It's an ontology service, right? Especially this one — it's meant for non-developers, beyond an ERD, isn't it?"

### Decision 2 — Self-hosting + AI-agent collaboration

Key insight (user):

> "What if we build the service while using the service ourselves? Make a local package, run it offline, fill it in and review continuously, and have the ontology service itself help the AI agent that's developing it?"

What this decodes to:

1. **Dogfooding** — use this project's own `docs/` as the vault for this service.
2. **Local package** — installable on the user's disk, runs offline (no Firebase needed).
3. **AI agent as partner** — Claude Code (which already reads source) should also be able to read and write the ontology.

This is the differentiator. **Generic ontology workbench (Protégé etc.) → "where AI and humans co-author a codebase mental model."**

---

## 2. Audience model (v11 — people and agents working from one codebase ontology)

| Audience | Role | Primary surface |
|---|---|---|
| **Planner / PM / marketer** | Understand what the product's codebase implements, which capabilities and policies it carries, and how a proposed change reaches the product | installed desktop app (`/topology` and Docs; `/ontology` is a compatibility redirect; macOS, Windows x64 beta), static/shared vault exports |
| **C-level / decision-maker** | Judge the product capabilities and implementation evidence behind a technical or strategic change | overview, topology, graph proof/impact summaries |
| **Developer** | Maintain the graph as implementation changes; connect code artifacts to domains/capabilities | installed desktop app (`/topology`, `/docs`; `/ontology` is a compatibility redirect) |
| **AI agent** (Claude Code, Codex, Cursor, …) | Read for context · write back findings · keep the graph current through verified MCP loops | MCP server (runtime-advertised read/write inventory), contextual topology handoff, agent heartbeat, explicit-project agent brief |

The single artifact serves every audience **when the decision is about a
codebase or the product it implements**: a local, git-backed ontology linking
business language, product capabilities, implementation evidence, and change
impact. Developer + agent workflows keep it fresh; the installed app/topology
is the shared reading and decision surface.

> **2026-06-06 correction (user).** Atlas is not a developer-only service. It
> should let planners, marketers, C-level decision-makers, developers, and AI
> agents see the core of a business/product quickly through the ontology. The
> developer + agent MCP loop is a wedge and maintenance engine, not the whole
> product.

> **2026-08-25 scope correction (owner).** The broad audience remains able to
> read and judge the ontology, but Atlas no longer presents itself as a general
> ontology for any product or organization. Every primary use starts from a
> codebase, the product it implements, or a change whose implementation evidence
> lives there.

---

## 3. AI-agent collaboration — what it concretely means

### 3-A. Read path (already works)

When an AI agent reads vault files (`projects/*.md`), the frontmatter directly expresses the ontology:

```yaml
---
slug: auth-platform
kind: project
domain: Authentication
capabilities:
  - Token issue
  - Permission check
  - Session tracking
elements: [JWT, Postgres, refresh-token]
dependencies: [user-service, audit-trail]
---

# Auth Platform

Owns user authentication, sessions, and permissions in one place ...
```

Frontmatter alone auto-stubs capabilities + elements + edges (already implemented). When an AI agent reads this vault, it gets the mental model immediately.

### 3-B. Write path (works)

While analyzing code, the AI agent commits newly discovered facts to the ontology.

Options:

1. **MCP server** — Claude Code/Codex calls `add_concepts` / `add_relations`
   after read-first and duplicate checks
2. **Contextual topology writing** — a person fills one typed relation socket
   beside the map and reviews the resulting frontmatter write

An agent can propose concepts and, once they are accepted, write them through
MCP. People judge that same meaning by reading plain Markdown, git diffs, and
the topology workbench. There is no second, program-only copy of the graph
anywhere.

### 3-C. Two-way sync

```
human edits Markdown or the contextual map writer
        │
        ▼
ontology graph (vault frontmatter)
        ▲
        │
AI agent reads codebase → adds nodes via MCP
```

Same graph. Same vault. Different input paths.

### 3-D. Project meaning finalization

Once the accepted writes are saved, the agent validates the vault and calls
`finalize_project_meaning` on one named `kind: project` node. The tool saves a
versioned record — a *receipt* — of the five competency answers, tied to that
project's current graph and to a cleaned-up note of where the source code came
from. It does not save the raw answers or the private path to your code, and
`ok: true` means one thing only: the receipt was written.

Asking again with `query_ontology({ operation: "agent_brief", project: SLUG })`
works the
`meaningAssessment` out from scratch. Three things stay separate: whether the
structure is complete, whether each competency answer has evidence behind it,
and whether the source has been rechecked. If a piece of evidence is still
unresolved, if the graph has changed, or if the source cannot be checked, the
answer comes back as `needs_evidence`, `review_required`, or `invalid`. Atlas
never blends those three into a single confidence score or percentage. You have
to name the project explicitly, because in a vault holding more than one
project an unnamed answer would be misleading.

---

## 4. Local package — how to distribute

### New target — macOS-first desktop app exploration (2026-05-25)

The installable macOS app is the first-class writable workbench, not a future
exploration. The user opens a vault folder from disk and keeps the same
markdown + MCP graph loop without a backend. In a plain
browser, root is the gateway; in the app, `/topology` is the explicit map address.

Quality bar: it has to feel like a real Mac app, not a web page in a window.
Compare against Obsidian, Claude Desktop, and Codex Desktop on the basics: the
`.app` launches reliably, asking for folder permission feels trustworthy, it
remembers recently opened vaults, it says clearly where the local data is, the
command and agent setup are easy to find, it works offline, and opening,
resizing, and closing the window behave the way Mac users expect. Anything
weaker than that stays an internal prototype; we do not hand it out.

Current distribution contract:

1. The Vite app folder (`src-tauri/target/desktop-frontend`) is the Tauri frontend payload.
2. The installed app opens local vaults through the native bridge and verifies
   current Docs, Topology (including contextual writing), Projects, Agents,
   and Git routes.
3. `/ontology`, `/ontology/edit`, `/ontology/studio` and `/ontology/insights` remain compatibility
   redirects into the topology workbench; they are smoke inputs, not separate
   product surfaces.
4. Signing, notarization, release slots, checksums, and installed-app proof
   remain tag-release gates.
5. Packaged MCP sidecars and auto-update remain separate distribution
   slices. npm distribution is retired; agent setup fails closed and points
   source contributors at local entry points.

Why Tauri first: this repo already builds a static frontend with trailing
slashes, the shape Tauri embeds. Electron remains a fallback if the desktop shell needs bundled
Node.js behavior, but it is heavier and macOS distribution still needs signing
and notarization.

What this first piece of work deliberately does not do: it does not add a
backend, a login, or any cloud service, and it does not change where the truth
lives. The desktop app is one more local window onto the same vault, not a new
place to store data.

Current readiness gates: `pnpm desktop:check` verifies the static export,
Tauri scaffold, and agent-handoff prerequisites before app smoke, while
`pnpm desktop:doctor` reports local Tauri CLI / Cargo / rustc / Xcode command
line tool readiness. The first `src-tauri/` shell is present; local prototype
execution now depends on Rust / Cargo being installed on the machine. See
`docs/DESKTOP-MACOS.md`.

2026-05-25 checkpoint: the first local `pnpm desktop:build` produced
`src-tauri/target/release/bundle/macos/Ontology Atlas.app` and the macOS
download artifact
`src-tauri/target/release/bundle/dmg/ontology-atlas_1.0.0_aarch64.dmg` after
adding the Tauri icon set derived from `public/logo.png` and a repo-owned
`hdiutil` DMG packager. The desktop shell now has a native Tauri vault bridge:
when WebView `showDirectoryPicker` is unavailable, it opens a native folder
dialog and adapts that folder into the same manifest/editor/image handle shape
used by the web prototype. The same adapter now carries ontology-block
import/export as well: INDEX import recursively reads the selected `.md` block
through the shim's `values()` iterator and keeps the approval-before-write merge
preview, while realm export writes its bounded subtree through a purpose-titled
native picker. The desktop root now waits for stored-vault restore;
if no vault is loaded in the Tauri runtime, it routes to `/docs/?intent=local`
and shows a vault setup welcome instead of showing the hosted marketing
landing page or immediately throwing a native picker over the workspace. The desktop picker also persists recent Tauri vault paths and can
reopen them without another Finder selection. The build also writes a `.sha256` checksum, and
`pnpm desktop:verify-app` launch-smokes the built `.app` long enough to catch
early Tauri/WebView startup crashes before DMG verification. `pnpm
desktop:verify-install` then mounts the generated DMG, verifies the
drag-to-Applications symlink target, copies the bundled app to a temporary
install folder, opens that installed copy through LaunchServices, and requires a
visible Ontology Atlas window plus Accessibility text before cleanup. The
`.github/workflows/release-macos.yml` accepts only a `workflow_dispatch` tag
input from `main`. An unprivileged admission job binds that tag to the current
`main` SHA before the main-only `release-signing` environment exposes
Apple/Tauri credentials. It then passes docs-vault freshness, desktop checker
tests, and native bridge tests before importing the certificate. It takes Apple Silicon
files built on `macos-15` (v1.5.0 was the last Intel build), route-smokes the static desktop payload,
runs `pnpm desktop:release-source -- --mode=pin` so the tag remains bound to the admitted SHA,
runs `pnpm desktop:release-tag` so the v-prefixed tag matches package/Tauri/Cargo
versions before signing, runs `pnpm desktop:sign`, packages the signed app, runs
`pnpm desktop:notarize`, staples the DMG, refreshes its checksum, verifies the
final mounted artifact with signing and notarization required, and launch-smokes
the app copied from the DMG before attaching the DMG to a draft
GitHub Release.
The publish job first checks that the tag has no existing GitHub Release, so a
rerun or manual draft cannot mix stale DMG assets with newly signed artifacts.
`pnpm desktop:verify-download -- --allow-draft` byte-checks those draft assets
before the workflow publishes the release as stable. `pnpm
desktop:verify-download` then runs again as the public hosted CTA gate: it
fails unless a public non-draft GitHub Release exposes a reachable
`ontology-atlas_*_aarch64.dmg` asset plus a matching `.sha256` checksum file
that names that same-version DMG, and it rejects unsupported extra
`ontology-atlas_*.dmg` names (an x64 DMG only up to v1.5.0) so the GitHub
Release page cannot show ambiguous macOS downloads; it also rejects a duplicate
DMG so each release has exactly one Apple Silicon download. The
protected desktop release workflow intentionally stops
there: the installed macOS app is local-only and does not require any website
deploy secrets. The separate GitHub Pages `deploy-pages` workflow owns the
static promo/download website and should be followed by `pnpm
desktop:verify-hosted` when the public `/ko/download/` route is expected to be
live.
`pnpm desktop:release-preflight`
is the local pre-tag command for readiness, docs-vault freshness, desktop
checker tests, runtime split tests, native bridge tests, runtime doctor, build,
route smoke, LaunchServices app content proof (`--open-app --require-window
--require-owner-name="Ontology Atlas" --min-window-size=1040x720
--require-accessibility-text="Ontology Atlas"`), DMG verification, and temporary
install smoke before credentials are used. `pnpm desktop:goal-audit -- --pr=<number> --tag=<tag>` requires PR and
tag evidence before starting that local preflight, then chains it with the
public release/hosted download status audit, giving the macOS desktop goal one
command that proves both the local artifact path and the public install path. It
writes `.tmp/desktop-goal-status.json` and `.tmp/desktop-goal-status.md` by
default, unless the operator overrides the evidence paths. The
post-release completion audit is
`pnpm desktop:release-status -- --pr=<number> --tag=<tag>`: it does not publish
anything, but it fails closed until tag/package/Tauri/Cargo version alignment,
PR review/merge readiness, active macOS release workflow availability, clean
local and remote same-tag Git ref slots, Developer ID direct-download secret names, public stable
GitHub Release state, and public DMG/checksum download verification all pass. Its
`--json` mode reports `ready`, `blockerCount`, and per-check `next` actions for
goal runners or dashboards that need structured release blockers; stdout JSON is
compact to avoid small-buffer truncation, and `--json-file` writes the same
snapshot as a pretty disk artifact when stdout may be wrapped by package-runner
logs. The hosted promo/download website deploys separately through GitHub Pages
(`deploy-pages.yml`) and is intentionally not part of this macOS app release
blocker snapshot.
`--markdown-file` writes a reviewer/operator checklist from the same audit
result. The snapshot carries `schemaVersion` and `generatedAt` so saved
release evidence has a stable contract and timestamp; `status`, `readyAt`, and
`blockedAt` make saved snapshots filterable by outcome, and each check carries a
stable machine id, `scope`, and `owner` with top-level `blockerIds` /
`localBlockerIds` / `externalBlockerIds` / `blockersByOwner` / `nextActions` so
automation can branch without scraping human labels; actionable blockers also
expose `commands[]` for exact diagnostics, setup prompts, pre-dispatch source
checks, post-merge tag creation/push, `desktop:release-run` exact workflow_dispatch watch, and public
download verification, and Developer ID direct-download signing blockers include `missingSecrets[]` for
release-operator reconciliation. GitHub Pages owns the separate website
deployment check and is not a macOS app release dependency. Firebase Hosting
is historical, not a current deployment surface. This is
evidence for goal completion, not a substitute for publishing signed/notarized
release assets.
The hosted landing page biases toward the installer selected from generated
release facts and product explanation; a visitor for whom
installation is not the path runs the MCP server from source.

### Option A — npm package + CLI (historical, retired)

> **Result (2026-07-27, `docs/DECISIONS.md`)**: The part distributed via npm within this was **abandoned**. The paragraph below is only a record of content reviewed at that time, not an actually executed command — so it is not written as a copy-pasteable code block.

Reviewed proposal: Download and run the latest CLI with one `npx` line from the project folder. View the current folder as a vault, launch the source development workbench on localhost:3210, open the browser to an alternative path during source checkout, and perform actual visual work in the signed macOS app.

Pros:

- Zero install friction (just `npm` / `pnpm`).
- Any project becomes a potential vault.
- Offline-first by default.
- The static build output ships as-is (static folder + tiny server).

Cons:

- Requires Node.js.
- Bundle is heavy after publish.
- Puts the distribution channel outside the product — a registry the user has
  to trust, and 38 files of guidance that stay false until someone publishes.
  This is what killed the npm half.

### Option B — macOS desktop app

Pros: feels local-first by default, removes the hosted-site mental model, and
can make folder picking / recent vaults / app launch more natural on macOS.
Cons: adds native packaging, signing, notarization, updater, and sidecar
questions that the web surface does not have.

### Option C — Just the static build + a guide

Use after `pnpm dev`. No packaging. Document with environment variables.

Pros: fastest. Zero new deps.
Cons: blocks distribution (clone overhead).

### Recommendation: installed desktop app (carrying the MCP server) as the daily workbench

> **2026-07-27 Update**: The distribution path was narrowed to **Option B** — a DMG with Apple signing and notarization. Here, *signing* is stamping the app with "who made this app" using a developer certificate issued by Apple, and *notarization* is sending that app to Apple's server for malware inspection. macOS blocks execution if either is missing.
> The app bundles and runs a compiled MCP server within its own bundle, and the 「Agent Connection」 button writes the agent-side config file on behalf of the user. Thus, **both the human-facing screen and the agent connection channel** are installed with one download. Option A's CLI remains via source checkout path; npm is not a distribution channel.
>
> **2026-08-01 Update**: Expanded the same Tauri bundle to Windows x64 public beta.
> Windows installers still lack code signing, so two risks are listed before the download button — SmartScreen showing "Publisher Unknown" warning, and installation potentially being blocked on company-managed PCs.
> This is not lowering macOS signing standards but rather an owner-approved exception to test beta demand. Windows CI requires dependency checks · Microsoft Defender checks · unattended installation · app execution · installed MCP operation to all pass before releasing, but does not claim to have checked Windows 11 SmartScreen screens.

The desktop proof has graduated from exploration into the primary visual
distribution track. Ontology Atlas should be the daily local workbench for users
who want to pick a vault folder, browse the ontology, repair relations, and run
graph proof without opening a hosted web editor. The MCP server remains the
agent execution track: it exposes the same graph to Claude Code, Codex, Cursor,
and other agents.

The hosted website is the product introduction and download entry point. It
opens no folder and is not a workbench. The installed app + MCP carry the real
local-first product promise; the website draws no map of its own.

---

## 5. The agent-as-partner surface

### 5-A. MCP server

The `ontology-atlas-mcp` server ships compiled inside the desktop app bundle;
npm publishing is retired (`docs/DECISIONS.md`, 2026-07-27). Claude
Code-compatible:

```json
// .mcp.json or settings — written for you by the app's "Connect agent" button
{
  "mcpServers": {
    "ontology-atlas": {
      "command": "/Applications/Ontology Atlas.app/Contents/MacOS/ontology-atlas-mcp",
      "args": [],
      "env": { "OATLAS_VAULT": "/absolute/path/to/vault" }
    }
  }
}
```

From a source checkout the same entry is `"command": "node"`,
`"args": ["/absolute/path/to/ontology-atlas/mcp/src/index.js"]`.

The running server advertises the current read/write inventory through
`tools/list`. Call `connection_info` for the vault and inventory the server
started with; use `mcp/README.md` for the per-tool contracts.

With this in place, the agent can answer **"which concept is this file an element of?"** directly during code exploration. No re-inferring every conversation.

### 5-B. Auto-generated ontology index in AGENTS.md / CLAUDE.md

At build time, dump the ontology's high-level structure as markdown:

```markdown
# This project's ontology (auto-generated)

## Domains
- Authentication: Token issue · Permission check · Session tracking
- Billing: Subscription · Usage · Invoicing

## Capabilities
- Token issue [auth-platform/iam-core]
- ...
```

When an agent enters the codebase, it sees this on the first page and picks up the mental model instantly.

---

## 6. Phases — broken into executable steps

### ✅ Phase 1 — Identity alignment (UI) — merged, historical route record

1. ✅ `/` becomes the ontology hub (superseded: gateway without a vault; map when a vault is available)
2. ✅ New `/topology` route
3. ✅ Landing copy — "Codebase ontology that grows with AI"
4. ✅ Slim demo — 21 → 6 containers, ~50 flat projects, ~42 ontology nodes

### ⏸ Phase 2 — Self-hosting — DEFERRED, historical

`bin` + CLI packaging. This pre-GitHub-Pages Firebase deployment note is
superseded; the current static website host is GitHub Pages.

### ✅ Phase 3 — AI agent partner — merged

1. ✅ `mcp/` package — MCP server (`ontology-atlas-mcp`)
2. ✅ Runtime-advertised MCP inventory: connection/root/toolset proof, list/get/find/query/compile/validate/analyze/index reads, batch concept/relation writes, narrow relation removal/replacement, concept patch/reclassification, dry-run-first rename/merge/delete/absorb writes, project-source connect/disconnect, and project-meaning finalization. `tools/list` is the exact current set; `mcp-verify` checks it.
3. ✅ Vault scaffold — the installed app `/docs` "Create starter seed" button creates the starter vault. (npm publishing retired 2026-07-27; there is no `npx` channel.)
4. ⏸ Auto-generated AGENTS.md — DEFERRED (manual updates + dogfood vault cover this)
5. ✅ `docs/ontology/` dogfood vault — describes our own mental model, including agent-practice notes as document nodes (census: `query_ontology` with `overview`)

### Agent practitioner concerns map

Ontology Atlas should not add AI-agent features because they look advanced. Each
agent-facing feature should reduce a known failure mode for Claude Code, Codex,
or another MCP-connected coding agent:

- **Context reliability** — show which AGENTS.md / CLAUDE.md / ontology nodes /
  MCP results are the basis for the next action.
- **Tool boundary** — keep MCP setup, tool filtering, approval boundaries,
  duplicate tool names, and failed connections visible before the agent writes.
- **Evidence loop** — make `health`, graph DB pack checks, and post-change sync
  easy to copy, run, and compare after a change.
- **Memory drift** — surface stale markdown memory, stale skills/hooks, and
  duplicate ontology concepts as graph maintenance work.
- **Workflow fit** — prefer simple composable workflows over long autonomous
  agent runs until the graph evidence supports more autonomy.

### 🔁 Phase 4 — Shared decision atlas (v8 correction)

R11 decided that "developers are the primary users." That decision remains correct for **the narrow entry point** (called a wedge in this document) — because those who can actually keep the vault of truth up-to-date are developers and their agents.
However, using it to mean "the product's entire user base is only developers" is abandoned. Atlas should be a workbench where planners, marketers, C-level executives, decision-makers, developers, and AI agents **share the same ontology** to quickly communicate business core, capabilities, implementation evidence, and impact scope.

### ⏳ Phase 4 execution — Wedge + shared surface

1. ✅ CLI command expansion (retired 2026-11-22, `init` and `cli/` on 2026-11-29; every read and write is MCP) — 54 commands across vault scaffold, MCP verify, import, repo bootstrap, deterministic compile, relationship explanation, transitive reachability, relation preflight + write, agent handoff, live agent activity heartbeat, growth/maintenance queue, graph CRUD, and graph deep dive
2. ✅ AI agent dogfood cycle — Claude Code verifies codebase analysis + add_concept workflow via mcp (R12 + R14 meta-verification)
3. ⏳ 10-minute shared understanding loop proof — Verify if core grasp via `init → bootstrap → topology/ontology` → MCP answer quality improvement → agent sync proposal → git diff review → improved next planning/development work is visible within 10 minutes in a new repository. If this doesn't happen, it's still just well-made components, not a product.
4. ⏳ Stakeholder-readable topology proof — Verify if non-developers can explain "what the core domain/capability is, what proves its implementation, and where changes have impact" by looking at `/topology` (with its current map/detail surfaces).
4. ~~VSCode plugin~~ — Removed in R15. Reason: As people move to AI agent terminals like Claude Code / Codex daily, VSCode's own market share has decreased. Code↔ontology movement / backlinks / writing already have equal value via mcp + cli.

---

## 7. Historical mission transition

This section preserves an earlier positioning transition. The current mission
and identity live in `AGENTS.md`; neither statement below is current authority.

### Old mission (historical, superseded; not the current AGENTS.md contract)

> The user writes prose; the system extracts concepts, relations, evidence; humans review and approve; the result grows into three views (topology, tree, ERD).

### Later mission (historical, also superseded)

> **A repo-native memory layer for AI coding agents, backed by an ontology of one codebase.**
>
> - Humans: review and refine the repo-local memory as normal markdown/git diffs.
> - AI agents (Claude Code, Cursor, Codex): read, query, and propose updates via MCP.
> - Bootstrap and sync reduce manual ontology authoring; the graph is maintained as a side effect of real code work.
> - All inputs share one vault graph. The current read/inspect workbench is the
>   Topology map with its INDEX and detail surfaces; retired tree and ERD
>   descriptions are historical records, not current product surfaces.
> - Distributed as an installed workbench plus a source-checkout MCP server
>   for AI-agent workflows; npm is not a distribution channel.

What changed:

- Cloud-extraction promise ("AI extracts") → collaboration promise ("AI agent partners").
- Cost model — the cloud LLM cost disappears (Claude Code already covers user's LLM cost).
- Identity sharpened — not a generic ontology tool, but **a local-first memory layer for AI coding agents**.

---

## 8. Current completion bar

The direction is no longer waiting on a phase pick. The active bar is evidence:

The checks below establish runtime availability. They are necessary but do not
close the v12 product thesis: unfamiliar-codebase meaning quality, correct human
judgment, and reuse across real tasks need their own evidence under V1–V4.

- Installed macOS app launches and route-smokes the ontology workbench surfaces.
- Topology + INDEX is the read/inspect surface, contextual map writing is the
  frontmatter relation-write surface.
- `/ontology` redirects to `/topology?index=expanded`; `/ontology/edit` and
  `/ontology/studio` redirect into `/topology` and translate legacy edit query
  strings; `/ontology/insights` redirects to the map, the Library Wiki or
  Harness At a glance. None of those redirects owns current chrome.
- Agent graph DB packs still expose health, scans, paths, relation checks,
  and explanation contracts without turning a screen into a query cockpit.
- MCP proof gates must stay runnable over `docs/ontology` before the goal is
  treated as complete.
