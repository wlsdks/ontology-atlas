---
title: Website Promises True
doc_type: spec
status: historical
area: product
date: 2026-12-13
decisions: []
---

# Website Promises True

## Person and moment

A developer or tech lead who hands changes to Claude Code or Codex on a
repository they own (the `marketer`'s brief, 2026-12-13) reads the Overview,
installs, and presses **Build ontology from code**. What they read must match
what then happens, and before installing they must know what it takes and why
the agent's own "done" summary is not enough. Nothing observed exists: no
capture, walk or owner quote shows a person reading this copy and then meeting
the write behaviour. Recording one is acceptance criterion 1.

**For whom, remembered for what.** For that developer; Atlas should be
remembered for telling the truth about what an agent did, starting with what
Atlas lets the agent write. Every line is tested against the marketer's
proposed message ("…on a map you and the agent keep as Markdown beside the
code"): "you keep" is false while the site says only accepted writes land. No
line drifts from the brief.

## Today

What the code does, per flow:

- **App chat with Claude Code or Codex, Ask before every write off (default,
  `src/shared/lib/preferences/agent-write-preferences.ts:11`).** In a turn the
  person sent, outside plan mode, with the turn's undo copy ready, an in-folder
  Markdown edit and the Atlas writes `add_concept(s)`, `add_relation(s)`,
  `connect_project_source` (an opened folder), `disconnect_project_source`,
  `finalize_project_meaning`, `patch_concept` (not blanking), `remove_relation`
  and `rename_concept` (not overwriting) apply without a card
  (`src/features/acp-session/model/permissions/standing-approval.ts:14-25`,
  `:138-145`, `:193-209`; `ask-permission.ts:217-242`), each shown as "Applied
  without review: {target}" (`messages/en/acpChat.json:359`). Five concept
  removals per turn pass; the sixth pauses on one card (`standing-approval.ts:31`;
  `ask-permission.ts:232-233`). Forced deletes, overwriting renames, blanking
  patches, `sources/`, unjudged organization documents, shell commands, paths
  outside the folder and dot paths ask (`standing-approval.ts:141-143`, `:160`,
  `:203-208`). Decision 620eb550 (2026-11-29) set this and retired Auto-approve
  (`docs/records/decisions/2026-11-29-agent-writes-apply-without-a-card-620eb550-f5f5-4a2b-87e2-88bbd6ed1741.md`).
- **Undo not ready.** Every such write asks; the turn says why once
  (`ask-permission.ts:227-231`; `messages/en/acpChat.json:361`).
- **First map.** **Build ontology from code** shows the path and waits for
  **Create** (`messages/en/firstRunStarter.json:26-28`), then sends one ordinary
  turn to the map's chat
  (`src/views/home/model/agent/use-topology-agent-orchestration.tsx:286-290`),
  so the whole map writes without stopping; its row says so
  (`messages/en/workCard.json:116`;
  `src/widgets/acp-chat-panel/ui/chat-panel/mapping-run/MappingRunRow.tsx:268`).
- **Ask before every write on.** Every write waits on a card
  (`messages/en/settings.json:227`; `ask-permission.ts:117`, `:220`).
- **API-key agent**: same rule, one card at the turn's end
  (`src/widgets/vault-agent-panel/model/use-vault-agent.ts:37-43`, `:205-212`).
  **Agent in its own terminal**: its own tool's rules decide (`README.md:45`).

The copy before this slice: "only what you accept is written"
(`messages/en/download.json:31`, `:72`), false by default; "asks you to allow
each write; with Auto-approve on…" (`messages/en/firstRunStarter.json:7`) and
"unless Auto-approve is on" (`messages/en/branchReview.json:47`), a retired
setting; ACP "asks before each write" (`messages/en/termHints.json:9`). Already
true and unchanged: `messages/en/vaultAgentPanel.json:37`, `:67`,
`settings.json:226-227`, `README.md:37`, `:45`,
`docs/guide/from-your-repo.md:34-36`.

The FAQ has two rows, privacy and code-graph difference
(`src/views/download/model/faq.ts:1`; `use-faq-entries.ts:51-54`), in a fixed
two-row layout (`src/views/download/ui/FaqSection.tsx:25-41`) on the Overview
(`OverviewPage` is `DownloadPage`, `src/views/download/index.ts:1`), quoted as
FAQPage JSON-LD (`src/app/routes/$locale/_site/overview.tsx:27-34`). "Where it
runs" left the FAQ on 2026-11-17 because other sections say it
(`docs/features/download.md:125`). No page says a signed-in agent is needed or
that the build spends its usage. The source-route links omit that the route
needs Git, Node.js 24, pnpm and Rust (`messages/en/download.json:14`, `:354`,
`:357`; `messages/en/appOnly.json:6`; `docs/guide/connect-agent.md:66`;
`README.md:49`). Platforms: Apple Silicon signed and notarized, Linux x64,
Windows x64 unsigned beta (`docs/FEATURES.md:114`); the Linux clause follows
`LINUX_SHIPPED` (`src/views/download/ui/release/OtherComputers.tsx:5`, `:49`).

The agent's summary is "a claim, not independent evidence"
(`docs/guide/what-is-atlas.md:24`). The map marks a concept whose cited files
changed after its document (`src/shared/lib/git/evidence-states.ts:28-40`;
`messages/en/download.json:33`); Merged lists the capabilities merged changes
touched (`messages/en/changeBriefing.json:2-4`). Both need concepts first.
`README.md:187` is the benchmark caveat, not a build-first claim.

## Patterns that already worked

1. **Undo instead of a warning** (Aza Raskin, "Never Use a Warning When You Mean
   Undo", A List Apart, 2007): confirmations become reflex clicks, so the
   action proceeds and undo protects. Fails when undo is hidden or partial.
   Borrowed: say plainly that writes go ahead and come back. New: Git is the
   second net.
2. **Self-declared labels drift** (App Store privacy labels; Geoffrey Fowler,
   Washington Post, 2021-01-29, found many false): one statement repeated on
   many surfaces goes false when nobody re-derives it. Borrowed as a warning:
   one promise, written from `standing-approval.ts`.
3. **Requirements before purchase** (Steam's System Requirements block;
   assumption): prerequisites before commitment prevent a dead-end install.
   Fails when stale. Borrowed: the agent need and its cost (usage, code sent to
   the provider) before download.
4. **A claim beside an independent check** (GitHub status checks beside a PR
   description; docs.github.com, "About status checks"). Fails as over-trust
   in a weak check. Borrowed: separate claim from check and state the limit
   (the map comes first).

## Problem and alternatives

Ranked by value against cost: (1) the write promise, the only item false
today and false in the first minute, so it decides whether the rest is
believed; copy only. (2) What you need: an absence that dead-ends an install
without a signed-in agent; one FAQ row. (3) Why not ask my agent: persuasion
against the real substitute, worthless if 1-2 are wrong. Next: Later 1.

For item 1, four ways to give the person the same knowledge:

- **A. Status quo.** Free; the person reads "only what you accept", then sees
  dozens of "Applied without review" lines and concludes Atlas lied or broke.
- **B. Product matches the site** (ask on the first build). Reverses 620eb550,
  whose reason was builds stalled on cards; the person loses an unattended run.
- **C. Copy matches the code (chosen).** Benefit first ("no file-by-file
  approvals"), then the proof (undo, the commit, the setting). Costs copy and
  ja/zh translation.
- **D. Say nothing about writes.** What an agent may write is a one-way fact
  (`AGENTS.md`); hiding it removes what the person must decide on.

For item 2, the download file rows were rejected: they are per platform, the
agent need is not. The row repeats platforms in one sentence because answer
engines quote FAQPage answers alone, which the 2026-11-17 removal did not
weigh. The code-graph row stays for a different visitor; its removal is Later 3.

## Flow

1. When the person reads the Codebase door and step 2 on the Overview, Atlas
   says the agent writes the first map in one run with no file-by-file
   approvals, and that any change comes back in the app or stays out of the
   commit.
2. When they open the FAQ, Atlas answers "What do I need?", privacy, "Why not
   just ask my agent what it changed?", then the code-graph row.
3. When they press **Build ontology from code** in the app, the hint says the
   same, naming Undo and Ask before every write.
4. When the agent writes a concept the person thinks is wrong, the chat lists
   it as applied and Undo restores it (unchanged), as the copy promised.
5. When undo is not ready, each write asks and the notice says why (unchanged).
6. When no map exists yet, the agent-summary answer has already said its marks
   and Merged help only from the first change after the map is built.

## States

| State | Web | macOS app |
|---|---|---|
| Empty: Overview first read | `download.doors.code.body`, `download.start.step2.body`; next: download | Out of scope — the app's `/` is the map, not the Overview |
| FAQ, Linux file shipped | `download.faq.items.requirements.a` (`shipped` branch) and `.source`, then `privacy`, `agentSummary`, `difference`; next: download | Out of scope — the app shows no FAQ |
| FAQ, no Linux file | `requirements.a` (`other` branch); next: download | Out of scope — the app shows no FAQ |
| Loading: first map run | Out of scope — the website runs no agent | Run row `workCard.mapping.approvalAuto`; each write `acpChat.appliedWithoutReview`; next: Undo or keep |
| Error: undo not ready | Out of scope — the website writes nothing | `acpChat.undoNotReady`, then a card per write; next: allow or reject |
| Partial: Ask before every write on | Out of scope — no setting on the website | `firstRunStarter.buildFromCodeHint` names it; each write waits on a card; next: allow or reject |
| Start card before Build | Out of scope — the website opens no folder | `firstRunStarter.buildFromCodeHint`; next: pick a code folder |
| Branch review, map files | Out of scope — app-only screen | `branchReview.mapFiles.help`; next: send the request |
| Term hint ACP | Out of scope — not on public pages | `termHints.acp.explanation`; next: close the hint |
| No app for this device | `download.files.otherDevices`, `download.otherComputers`, `appOnly.otherComputers`; next: sample map or source guide | Out of scope — the app already runs here |
| Release lacks a platform | `download.files.notInRelease`; next: sample map or source guide | Out of scope — the app already runs here |
| Largest measured vault | This repository's map, 87 nodes (vault census, 2026-12-13): copy is count-free | Same copy; removals past five per turn pause on one card |

## Copy

All keys are written in `messages/en/*.json` and `messages/ko/*.json`. The
builder adds `ja` and `zh` translations of the same keys (see criterion 6).

| Key | Where it appears | English |
|---|---|---|
| `download.doors.code.body` | Overview, Codebase door | An atlas folder in your repository holds one Markdown file per concept: what a part of the code does, why it is built that way, and what depends on it. Your coding agent drafts the first ones from the code in one run; take back any you do not want in the app, or leave it out of your commit. |
| `download.start.step2.body` | Overview, step 2 | No file-by-file approvals: the first card offers to have your coding agent read the code and write a first map in one run, broad areas first. Any change can be undone in the app, or you can have it ask before every write. |
| `download.faq.items.requirements.q` | Overview FAQ row 1, JSON-LD | What do I need? |
| `download.faq.items.requirements.a` | same | The app, and Claude Code or Codex signed in on the same computer to build the map. Building it is an ordinary task for that agent: it counts toward the agent's own usage, and the code it reads goes to the agent's provider, as it does whenever you code with it. {linux, select, shipped {The app runs on Apple Silicon Macs, signed and checked by Apple, on Linux x64, and on Windows x64 as an unsigned beta.} other {The app runs on Apple Silicon Macs, signed and checked by Apple, and on Windows x64 as an unsigned beta.}} |
| `download.faq.items.requirements.source` | same, second paragraph | Without the app, you can still connect a coding agent by running the MCP server from the source code; that needs Git, Node.js 24, pnpm and Rust. |
| `download.faq.items.agentSummary.q` | Overview FAQ row 3, JSON-LD | Why not just ask my agent what it changed? |
| `download.faq.items.agentSummary.a` | same | You can, but its answer is its own account of its work, not a check of it. Atlas shows what a change touched from the files that actually changed: the map marks each concept whose code changed after the concept was written, so you know what to recheck, and the app's Merged screen lists the parts of the map each change merged into main touched. Both work from the map, so they help from the first change after your agent has built it. |
| `download.otherComputers`, `appOnly.otherComputers` | Overview hero; app-only page in a browser | Shipped: …On an Intel Mac or a phone, `<sample>`see a sample map`</sample>`. An Intel Mac can also `<guide>`run the MCP server from the source code`</guide>` to connect a coding agent; that needs Git, Node.js 24, pnpm and Rust. (The `other` branch says the same for an Intel Mac or a Linux computer.) |
| `download.files.otherDevices` | Download, Other devices | …and an Intel Mac can `<guide>`run the MCP server from the source code`</guide>` to connect a coding agent; that needs Git, Node.js 24, pnpm and Rust. |
| `download.files.notInRelease` | Download, missing platform | {tag} has no {platform} file. Until one ships, `<sample>`see a sample map`</sample>` or `<guide>`run the MCP server from the source code`</guide>`; that needs Git, Node.js 24, pnpm and Rust. |
| `firstRunStarter.buildFromCodeHint` | App start card, Build ontology from code | Get a first map without approving file by file. Pick a code folder and Atlas shows where it will create the atlas folder; your coding agent then reads the code and writes the map in one run. Undo takes back any change, or turn on Ask before every write in Settings to approve each write first. |
| `branchReview.mapFiles.help` | App branch review, map files | (sentence 3 replaced) Its changes to the map are written as it goes, and Undo takes any of them back; with Ask before every write on, each one waits for your answer. |
| `termHints.acp.explanation` | App term hint for ACP | The standard way an app like Atlas holds a conversation with a coding agent, and asks you when a step needs your answer. |

FAQ order is requirements, privacy, agentSummary, difference. Website lines
describe the setting in words ("ask before every write") because a visitor has
not seen the app; app lines name the label.

## Edge cases

- **Zero or one write**: the copy names no count; one write shows one
  "Applied without review" line.
- **Largest**: 87 concepts (this repository's map); a sixth removal in a turn
  pauses on one card (`standing-approval.ts:31`).
- **First run**: Flow 3; the hint shows before the folder exists.
- **Hangul**: Korean keeps Claude Code, Codex, Git, Intel, Apple Silicon,
  Windows and MCP in Latin script (`scripts/lib/i18n/keep-terms.mjs:1-37`).
- **Moved or unreadable folder**: existing errors, unchanged
  (`messages/en/firstRunStarter.json:23-25`).
- **Two edits at once**: asks queue (`ask-permission.ts:88`, `:290-293`).
- **Offline**: the Overview is prerendered; the FAQ needs no network.
- **No Linux file in a release**: the `other` branch of `requirements.a`.

## Out of scope

- The Overview headline, lead and `metadata` title and description, and the
  first-run title: the owner question below decides them.
- Changing the write rule itself: decision 620eb550 stands (alternative B).
- `docs/guide/first-five-minutes.md` and the localized READMEs: Later 4.
- A gate pinning these sentences: prose is not pinned (`.claude/rules/documentation.md`).
- The vault capability "Meaning write review", whose excerpt says a change is
  accepted before it lands: a vault change goes through `/ontology-sync`.

## Acceptance criteria

1. **Observed walk first.** Given a developer new to Atlas who reads the
   Overview, then presses Build ontology from code in the installed app, the
   recorded walk (attached to the PR) captures what they expected to be asked;
   it fails if they expected to approve each file.
2. Given the Overview in en and ko, the FAQ shows four rows in the order
   requirements, privacy, agentSummary, difference, and the FAQPage JSON-LD
   carries the same words (`src/views/download/ui/FaqSection.test.tsx`,
   `DownloadPage.test.tsx`).
3. Given `LINUX_SHIPPED` false, the requirements answer names no Linux build;
   given true, it names Linux x64 (`FaqSection.test.tsx`).
4. Given Ask before every write off and undo ready, a first-map `add_concepts`
   applies with no card and a notice naming it; given it on, a card appears
   (`src/features/acp-session/model/permissions/ask-permission.test.ts`).
5. **Recovery proof.** Given a first map just written, when the person presses
   Undo all, the atlas folder's files return byte for byte
   (`src/shared/lib/agent-undo/undo-turns.test.ts` and criterion 1's walk).
6. Given the ja and zh catalogues, `message-catalog-rules.contract.test.ts`
   passes and `check-translation-coverage.mjs --locale ja|zh` reports zero
   errors (today each lacks 5 keys and drops "Git" from 4 strings).
7. Given the Overview at 1440 and 390 in dark mode, `pnpm ui:look` captures
   show the two doors at equal height and each FAQ lead sentence in primary
   ink (captures attached to the PR).
8. Given every locale's catalogue, a one-time search in the PR's test plan
   finds no setting called Auto-approve, in English or its former Korean label.

## Risks

1. **The promise drifts again** when the write rule changes. Answer: the lead's
   decision fragment names these keys; the builder may pass the label from
   `settings.askBeforeEveryWriteLabel` as an argument instead of repeating it.
2. **"No file-by-file approvals" reads as "no control."** Probe: criterion 1's
   walk asks what happens to an unwanted file; if the person cannot say "undo
   it or leave it out of the commit", lead with that.
3. **Four FAQ rows crowd the page's end.** Criterion 7's captures judge it;
   Later 3 removes the code-graph row if they do.

## Later

1. Point to Merged once the first map exists; next when the walk shows people stop after the build.
2. Move the build game up the Overview; next when visitors miss how the map is made.
3. Fold the code-graph FAQ row into "Atlas compared"; next if criterion 7's captures crowd.
4. Rewrite `docs/guide/first-five-minutes.md` benefit first; next after the owner question is answered.
5. One shared benefit-first line per feature on site and in app; next after Later 4.
6. Rename Overview, Ontology, Workshop, FDE and General view plainly; last, as renames touch routes, captures and guides.

## Owner question

Decision d2752fdd (2026-12-12, your choice) put "One Markdown folder, kept by
you and your coding agents." over two equal doors, Codebase and FDE. The
marketer finds it leaves out the change the person gets and speaks to two
groups, and recommends "When your coding agent says it's done, Atlas shows you
which parts of your product the change touched, on a map you and the agent
keep as Markdown beside the code," with FDE on its own page. Keep the current
headline, or take the marketer's?

- **Keep**: d2752fdd stands; the doors stay equal; this slice ships as is.
- **Take the marketer's**: a new decision supersedes d2752fdd's headline and
  doors; FDE moves to its own page, which adds a route and its decision
  fragment; the hero, lead, metadata and first-run title change in a follow-up
  spec. This slice ships unchanged under either answer.

## Revisions

<!-- One line per change, newest last: what changed and why. An owner decision after the draft is a revision. A reversal of the spec's core is a new spec that names this one in `supersedes`. -->

- 2026-12-13: first draft.
- 2026-12-13: owner question answered. The owner handed it to the marketer and
  the product-planner, who chose neither option as written: the headline and lead
  move to the developer's moment after an agent's change, the two equal doors
  become stacked sections with the organization folder lower on the same
  Overview, and no route is added. A follow-up spec and decision carry it; this
  slice ships unchanged.
- 2026-12-19: status set to historical. Its slice shipped unchanged; the owner's follow-up went to overview-developer-first.
