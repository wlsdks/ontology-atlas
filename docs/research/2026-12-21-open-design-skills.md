---
title: Open design skills for coding agents, and what a monitoring screen can learn from them
doc_type: research
status: current
area: design-system
date: 2026-12-21
---

# Open design skills for coding agents, and what a monitoring screen can learn from them

**Question.** Which open agent skills and instruction files for interface
design, published in 2025 or 2026, are good enough to learn from? For each,
which techniques would most improve a desktop screen that shows agents at
work, stated as one instruction we can test on a mockup? Two sources already
covered elsewhere, and the essays of individual designers, are left out.

**Answer.** Four files are worth reading closely: the tool-surface ("operate")
references and screenshot views of Impeccable (S4, S22), the interface-design
skill for dashboards (S10), Anthropic's frontend-design skill in its 2026 form
(S1), and the read-only review gate of improve-ui (S8). Vercel's guidelines (S2)
are a solid hygiene list. None of the sources reports a measured result we
could read: every technique below is asserted by its authors, and only S9
ships an eval set. Most of the popular collections run
code or call a hosted service, so we take their ideas and install none of them.

The eight techniques below are not on our existing list of eleven.

## Ranked techniques for an agents-at-work screen

Each technique ends with an instruction we can test on a mockup.

### 1. Motion follows how often a thing changes

Several files agree that what changes many times a minute, or what the user
does many times a day, should not animate; only rare changes of state earn
motion (S10, S19). Looping animation stops while off screen (S8), and one
prominent animation plays at a time (S19). The opposite advice, a looping
pulse or shimmer on every active component (S18), is the one to refuse: on a
screen full of running agents it becomes constant noise and costs energy.

Test: record 60 seconds of the mockup with eight agents running; no element
moves unless its state changed (started, finished, failed, needs the user),
and nothing loops while its state is unchanged.

### 2. Count the fingerprints of generated design

S1, S4, S5 and S15 each list the looks a model falls into when nobody chooses.
Their union, as it applies to a dark tool: tracked capital labels above
headings, small details strung together with dots, monospace used to look
technical rather than for code or measured numbers, a coloured bar down one
side of a rounded card, coloured glow halos with no offset, identical cards
with one shadow, a big-number hero tile, section numbers that are not a
sequence, and near-black with one acid accent (S1, S4). S1 calls them
defaults rather than bans: a reason written down earns one back.

Test: list every instance of each fingerprint in the mockup; the count is zero,
or each instance has a one-line reason beside it.

### 3. A live figure shows when it changed

On a tool screen, a value that varies carries a short trace of its past, with a
mark where it turned (S4). This goes beyond a small chart beside the
number: the onset is the fact a person watching agents needs (when did this
agent stall, when did memory climb).

Test: every live figure that changed in the last ten minutes shows the time of
that change, on its trace or in words, without hovering.

### 4. A busy indicator waits, then stays

Show a spinner or skeleton only after a short delay, and once shown keep it up
for a minimum time, so fast answers do not flicker (S2 gives roughly 150 to
300 ms of delay and 300 to 500 ms of minimum). Skeletons copy the final layout
(S2, S15).

Test: a status that resolves within the delay never shows an indicator; one
that is shown stays at least the minimum; the skeleton and the loaded row have
the same outline.

### 5. Three-value and weight views of the screenshot

Impeccable turns one screenshot into views a reviewer looks at together: a
grayscale, a blurred one, a three-value posterised one (dark, mid, light), a
mirrored one that breaks familiarity, and a heat map of visual weight with the
centre of mass marked against the geometric centre (S22). The blurred view is
on our list already; the three-value and weight views are new. The file
builds the sheet; a citation check found no harness that measures the views
and no published results in that part of the repository (S22).

Test: in the three-value view, the agent that needs the user is the only
non-text element in the extreme value class, and the surface layers stay
distinct; in the weight view, the centre of mass sits on the region that
answers the screen's main question.

### 6. One depth strategy on dark surfaces

Choose borders, soft shadows, layered shadows or tonal steps, and do not mix
them (S10, S4). On dark, raise a surface by a few points of lightness in one
hue, draw borders as faint white, let a raised element carry a faint ring
rather than a shadow, place popovers one step above their parent, and make
inputs a little darker than what surrounds them (S10). Tint borders and
shadows toward the background hue (S2). The sources disagree on sidebars: S10
keeps them on the canvas colour, S4 gives them a second neutral layer.

Test: sample every surface colour; all share one hue and differ only by a
fixed lightness step; no element carries both a border and a wide soft shadow.

### 7. Standard working parts, and one idea that is the screen's own

Split a working screen's decisions in two. What a person uses by habit, where
regions sit, how to move between them and how controls look, follows the
tools of its kind and is never taken from a visual theme; a terminal or a
cockpit brought in as a theme comes back as a costume (S4). Hide the
product's name: a stranger should still recognise the kind of tool and be
able to finish the task (S4). Our own addition: write the screen's one idea
in a sentence, as in our example, every agent on one shared clock, and mark
each place in the mockup where it shows.

Test: the mockup's signature move fits in one sentence; every control is a
standard control; with the name hidden, a reader can say what the screen is
for.

### 8. A review finding needs three proofs

A design review keeps a finding only when it cites the rule that governs the
property, shows that rule reaches this surface, and states exactly one
correction; it then tries to refute each finding, removes overlaps and stops
at three (S8). Hierarchy, density and clarity need a rendered screenshot, not
source alone (S8). A choice that is coherent but not the reviewer's taste is
not a finding (S10), and a finding describes the problem and its effect
rather than a pixel prescription (S11).

Test: each finding in a mockup review names its rule, its screenshot and one
fix; there are at most three; none reads as a preference.

## Other ideas worth knowing

- Before each component, write a short checkpoint: the focal element and how
  it wins, palette, depth, type levers, density, each with a reason (S10).
- A table of the excuses an agent gives itself, each with its rebuttal, is a
  way to write instructions that hold (S15).
- A page that shows every component in every state, with a script that lists
  components no page shows, catches missing states (S9).
- Through a whole flow, call an action by one name, so that its button and
  the message confirming it use the same word (S1).
- Steering one design dimension at a time gives more predictable output than
  steering all at once (S12).
- A review skill can bundle its rule list pinned to a commit and a hash
  instead of fetching it each run; Vercel's skill moved to that in October
  2026 (S3).

## Sources to avoid, and why

Install none of these. Their ideas may still be read.

- **Rams (S14).** It registers a hosted server and tells the agent to send UI
  files to it in preference to its own checklist. That is a transfer the user
  did not ask for, and it promotes the maker's service.
- **Stitch taste-design (S18).** It asks for looping motion on every active
  component, spring physics everywhere and high default creativity, and it
  needs Google's hosted Stitch. This is the clash case for a calm dark tool.
- **Anthropic's aesthetics prompt (S12).** It asks for distinctive fonts, bans
  system fonts, and wants layered gradients and patterned backgrounds plus a
  staggered page load. That this clashes with a calm dark tool is our
  judgement, not the notebook's. Anthropic's own later skill now lists
  gradient washes and per-section entrances as defaults to avoid (S1).
- **UI/UX Pro Max (S6).** It runs Python over catalogues of named looks
  (glass, clay, aurora, bento). Picking a look from a menu leads to dated,
  decorative results. It also writes design files into the project.
- **Code and hooks.** Taste Skill (S5) adds a stop hook that runs Node and
  ships an effects library. Impeccable (S4) installs through npx, runs a
  launcher every session, hooks every UI edit and has a live mode that edits
  source. The shadcn skill (S9) runs the latest npm package when it loads. The
  design-review agent (S11) asks for shell, write, web and full browser tools.
  Vercel's installer (S2) downloads unpinned rules into several agents' home
  folders.
- **Design Lab (S16).** Its README says MIT but no licence file was found, so
  we take ideas only. It also adds
  a temporary route to the user's app.
- **Generic lists (S17).** Low value next to the motion sources we already
  have.

No file told the agent to name or credit its maker in its output. S14 steers
the agent to the maker's paid service. S18 requires the maker's product.
S10 and S11 cite other companies' products as their quality bar.

## Points of disagreement

- **Grey with one accent.** S8 and S10 recommend one accent on neutrals. S4
  counts a neutral screen with a single accent as the ordinary look of such
  tools, not as restraint, and asks for a fuller, deliberate palette on the
  frame of the app. This is our open design question, not a rule.
- **Monospace numbers.** S18 wants monospace for every number in dense
  layouts. S4 and S1 count monospace used as a technical costume as a
  fingerprint. Tabular figures in the UI face satisfy both (S2, S19).
- **Typeface choice.** S10, S12 and S18 push away from system and familiar
  faces. S4 allows them on tool surfaces.

## What stays unproven

- A citation check on 2026-12-21 opened 19 sources: 20 of 22 licence claims
  were supported and 2 partly (S14, S16: MIT in the README, no licence file);
  of 16 content claims 13 were supported and 3 partly (S8, S12, S22), all
  reworded here. S13, S20 and S21 were not opened.
- Whether any of these techniques improves our screens. No source published a
  measured comparison we could read. S9 has an eval set without published
  results. Replaying two or three of our
  mockups with and without techniques 1 to 7, then ranking them blind, would
  settle it.
- Anthropic's article on the frontend skill (S21) and OpenAI's guide and Codex
  frontend skill (S13) were not read. The OpenAI terms forbid automated
  extraction, and we did not look up Anthropic's site terms. A person can read
  both.
- Tessl's registry scores per skill (S20) were refused under its terms.
- The S7 directory names more skills than we read.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [anthropics/skills: frontend-design SKILL.md](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md) | Anthropic, 2026-09-03 | 2026-12-21, full, api | Apache-2.0 (LICENSE.txt in the skill folder) | Generated-look fingerprints are defaults, not bans; structure encodes information; one name per action through a flow; plan reviewed against the brief | ours | asserted |
| S2 | [vercel-labs/web-interface-guidelines](https://github.com/vercel-labs/web-interface-guidelines) | Vercel Labs, 2026-10-05 | 2026-12-21, part, api | MIT (LICENSE, 2025 Vercel Labs) | Busy indicator delay and minimum; skeletons match layout; tint borders toward background; installer fetches unpinned rules | ours | asserted |
| S3 | [vercel-labs/agent-skills: web-design-guidelines](https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines) | Vercel, 2026-10-29 | 2026-12-21, full, api | MIT stated in README; no LICENSE file found | Review against a rule list pinned by commit and hash; findings as file and line | ours | asserted |
| S4 | [pbakaus/impeccable: operate references and craft floor](https://github.com/pbakaus/impeccable/tree/main/skill/reference) | Paul Bakaus, 2026-12-03 | 2026-12-21, part, api | Apache-2.0 (LICENSE) | Layout, navigation and controls never come from a theme; costume warning; name-covered check; a trace with its turn marked; operate-mode bans; grey plus one accent is not restraint; runs code | ours | asserted |
| S5 | [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill) | Leonxlnx, 2026-12-17 | 2026-12-21, full, api | MIT (LICENSE, 2026 Leonxlnx) | Answer beside evidence, totals reconcile after a filter; fingerprint list; stop hook runs Node | ours | asserted |
| S6 | [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | Next Level Builder, 2026-12-08 | 2026-12-21, part, api | MIT (LICENSE, 2024 Next Level Builder) | Runs Python over catalogues of named looks; nothing new for us | ours | asserted |
| S7 | [ibelick/ui-skills: skill directory data](https://github.com/ibelick/ui-skills) | ibelick, 2026-12-19 | 2026-12-21, part, api | MIT (repository licence) | Leads to further skills only | ours | none |
| S8 | [ibelick/skills: baseline-ui and improve-ui](https://github.com/ibelick/skills) | Julien Thibeaut, 2026-11-30 | 2026-12-21, full, api | MIT (LICENSE, 2026 Julien Thibeaut) | Pause loops off screen; one accent per view; three-proof finding gate, cap at three, hierarchy needs a render | ours | asserted |
| S9 | [shadcn-ui/ui: skills/shadcn](https://github.com/shadcn-ui/ui/tree/main/skills/shadcn) | shadcn, 2026-12-07 | 2026-12-21, part, api | MIT (LICENSE.md, 2023 shadcn) | State-matrix page with a coverage script; eval set of prompts with expectations; runs npx at load | ours | asserted |
| S10 | [Dammyjay93/interface-design](https://github.com/Dammyjay93/interface-design) | Damola Akinleye, 2026-06-20 | 2026-12-21, full, api | MIT (LICENSE, 2026 Damola Akinleye) | Motion by frequency; one depth strategy; dark lightness steps, faint borders and rings; taste is not a defect | ours | asserted |
| S11 | [OneRedOak/claude-code-workflows: design-review](https://github.com/OneRedOak/claude-code-workflows/tree/main/design-review) | Patrick Ellis, 2025-08-19 | 2026-12-21, part, api | MIT (LICENSE, 2025 Patrick Ellis) | Live screen first; problems not prescriptions; broad tool grant | ours | asserted |
| S12 | [anthropics/claude-cookbooks: prompting for frontend aesthetics](https://github.com/anthropics/claude-cookbooks/blob/main/coding/prompting_for_frontend_aesthetics.ipynb) | Anthropic, 2025-10-21 | 2026-12-21, part, api | MIT (repository licence) | Steer one dimension at a time; its font, gradient and background advice clashes | ours | asserted |
| S13 | [OpenAI: designing delightful frontends with GPT-5.4](https://developers.openai.com/blog/designing-delightful-frontends-with-gpt-5-4) | OpenAI, undated | 2026-12-21, refused | Terms of Use forbid automated extraction from its websites | nothing | none | none |
| S14 | [rams-design/rams-plugin](https://github.com/rams-design/rams-plugin) | Rams, 2026-10-31 | 2026-12-21, part, api | MIT stated in README; no LICENSE file found | Hosted review server receives UI files; avoid | ours | asserted |
| S15 | [addyosmani/agent-skills: frontend-ui-engineering](https://github.com/addyosmani/agent-skills/blob/main/skills/frontend-ui-engineering/SKILL.md) | Addy Osmani, 2026-12-16 | 2026-12-21, part, api | MIT (LICENSE, 2025 Addy Osmani) | Rationalisation table; reference-led design contract; red flags | ours | asserted |
| S16 | [0xdesign/design-plugin: design-lab](https://github.com/0xdesign/design-plugin) | 0xdesign, 2026-01-18 | 2026-12-21, part, api | MIT stated in README; no LICENSE file found; ideas only | Five variants in a throwaway route, then remove it | ours | asserted |
| S17 | [wshobson/agents: interaction-design](https://github.com/wshobson/agents/blob/main/plugins/ui-design/skills/interaction-design/SKILL.md) | wshobson, 2026-03-07 | 2026-12-21, part, api | MIT (repository licence) | Generic timing bands; nothing new | ours | asserted |
| S18 | [google-labs-code/stitch-skills: taste-design](https://github.com/google-labs-code/stitch-skills/blob/main/plugins/stitch-utilities/skills/taste-design/SKILL.md) | Google Labs, 2026-11-21 | 2026-12-21, part, api | Apache-2.0 (LICENSE) | Looping motion on active parts and mono numbers; the clash case | ours | asserted |
| S19 | [raphaelsalaja/userinterface-wiki: skills](https://github.com/raphaelsalaja/userinterface-wiki/blob/main/skills/SKILL.md) | Raphael Salaja, 2026-03-17 | 2026-12-21, part, api | MIT (license.md, 2026 Raphael Salaja) | No motion for frequent actions; one prominent animation; tabular and disambiguated figures | ours | asserted |
| S20 | [Tessl registry: frontend-design review](https://tessl.io/registry/skills/github/anthropics/skills/frontend-design/review) | Tessl, undated | 2026-12-21, refused | Terms forbid automated access to the platform | nothing | none | none |
| S21 | [Anthropic: improving frontend design through Skills](https://claude.com/blog/improving-frontend-design-through-skills) | Anthropic, undated | 2026-12-21, search result | site terms not looked up; not opened | Unconfirmed: model output converges on one look | ours | none |
| S22 | [pbakaus/impeccable: screenshot views](https://github.com/pbakaus/impeccable/blob/main/crates/comp/src/views.rs) | Paul Bakaus, 2026-12-19 | 2026-12-21, part, api | Apache-2.0 (LICENSE) | Three-value, mirror and weight views of a screenshot on one sheet; no measuring harness or results found | ours | asserted |
