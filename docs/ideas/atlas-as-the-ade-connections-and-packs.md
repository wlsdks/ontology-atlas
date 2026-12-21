---
title: Atlas as the ADE: connections that feed the map, and one pack for many projects
doc_type: idea
status: draft
area: product
date: 2026-12-20
description: "Parked 2026-12-20: what to connect next (API contracts, PR reasons, CI, Confluence), when to invite it, and updating one rules pack across many projects; 2026-12-21: Jira tickets filed by an agent and worked from."
---

# Atlas as the ADE: connections that feed the map, and one pack for many projects

**Parked on 2026-12-20.** The owner asked what else Atlas should connect, how to make connecting
easy, and how to update one set of specs, rules and skills across every project at once. The
planner, designer and researchers worked it through on 2026-12-20; the owner parked the rest to save
effort. Nothing here is built. What was chosen already has its own spec:

- Specs tied to concepts and code, and API contract files found in the code folder:
  `docs/specs/2026-12-20-specs-tied-to-code.md`.
- The empty Wiki showing who writes pages and what a page cites:
  `docs/specs/2026-12-20-wiki-empty-stage-shows-the-model.md`.
- Downloading only the ticked iCloud notes in the Obsidian import:
  `docs/specs/2026-12-20-icloud-selected-download.md`.

## Direction the owner set

- Atlas does not compete with notes apps as a document tool. Every connection feeds the code map:
  documents and signals tied to code and Git.
- A person sees at a glance in the app what Atlas did and what they gain, or a developer uses the
  terminal instead.
- Connecting must be easy: Atlas finds what it can, the person gives only what only they can (a
  sign-in, one secret), and the next step is invited where it pays off.

## Decisions taken by the lead on 2026-12-20

1. Atlas does not read a service's API with the person's token for now; the connected agent reads,
   as today. Revisit with a decision record after the Confluence token probe below.
2. Atlas may create a pack-update branch in a registered code repository, only on a press, a new
   branch per repository, never touching the checked-out branch. A decision record comes with the
   build.

## Confluence (research, 2026-12-20)

- Recommended: Atlassian's hosted Rovo MCP server with a personal API token scoped to read and
  search (Cloud only). The organization admin must allow API-token authentication. Unproven: that
  the in-app agent session passes the token header to a remote address; one curated run decides it.
  The 2026-09-07 catalogue decision does not cover a remote address that asks for a value, so this
  needs a decision record.
- Not recommended: the community `mcp-atlassian` server. It covers Cloud and Data Center, but had
  many security advisories in ten months and its Cloud token sees everything the person can see.
- Data Center via a separate npx server returns storage XHTML and has write tools with no switch
  found; later.
- Copies land under `sources/confluence/<space>/` as Markdown and go through Compile like any
  source. Page text reaches the agent's model provider; Atlas's local transfer log does not cover
  that traffic and must not say it does.

## The Wiki and "LLM wiki" (positioning, 2026-12-20)

Do not lead with "LLM wiki": many community repositories fit the phrase. The Wiki is a second door
for the same core person (developers handing work to coding agents), for documents behind the
code. What a notes app does not do: each sentence names its source, and a page is marked when its
source changes. Avoid "AI-powered", "RAG", "embeddings", "no hallucinations" and superiority claims.
Falsifier: three of five recorded developers name the Wiki, not the map, as why they installed.

# Part B — Connections that feed the map

Under the Part A frame, a connection is worth building when it adds **a promise or a reason** to
code. Contracts and PRs qualify. A document that is only copied into the Wiki does not.

## B1. Today (cited)

- Library › "Bring from Notion, Jira and more" (`messages/en/library.json:405`) has four steps
  (`src/widgets/library-import/model/import-flow.ts:104`) and these tiles: Notion, GitHub,
  Another (`:39-43`). It copies documents into `sources/<service>/` (`:121-138`). It ends with
  "Access to the service has not been checked" (`messages/en/libraryImport.json:44`).
- Catalogue: 4 entries captured 2026-09-07 (`src/shared/config/mcp/mcp-catalogue.generated.ts:4`).
  GitHub needs **Docker** plus a PAT. Hosted OAuth left the catalogue because the in-app session
  cannot sign in (`docs/DECISIONS.md:463-469`). A deep link only pre-fills (`:653-660`).
- Atlas reads public PR descriptions without a token, on a press (`docs/features/change-briefing.md:309-315`;
  `outbound-paths.ts:93-98`). It parses PR numbers from commits (`src-tauri/src/git/briefing/prs.rs:136`).
- **Measured:** 638 of 638 first-parent commits on `main` in the last 30 days name a PR. A naive
  `KEY-123` match mostly finds `UTF-8` (30), `SHA-256` (26), `UTF-16` and `RUSTSEC-2026`, so a
  ticket prefix must be confirmed, not guessed.
- Workshop's rail stops at `main`: "Git does not tell pre-push, push, PR or CI yet"
  (`docs/features/work-status.md:403-404`).
- Nothing in `src-tauri/src` or `docs/features` reads OpenAPI, AsyncAPI, GraphQL or proto.

## B2. Ranked candidates (value guessed unless marked measured)

| # | Connection | Adds what Git alone cannot | Auth, possible today? | Setup, counted | Risk | Value |
|---|---|---|---|---|---|---|
| 1 | **API contracts in the repo** (OpenAPI/Swagger; later AsyncAPI, GraphQL SDL, `.proto`) | Endpoints under the concept that owns them. "N endpoints no concept explains". "This branch changes the contract" | None: a file in the bound code folder; nothing leaves | 0 to find, 1 press to see | Generated specs; 500+ operations; many specs in a monorepo | Guessed high for backend repos; share unmeasured |
| 2 | **GitHub PRs and issues** | The reason behind the change, on the capability and on the Review row | Public: works today. Private: Docker + PAT, or Atlas reads with the token (decision 1 above: not for now) | Public 1 press. Private: 3 Atlas presses + GitHub's token page | Rate limit 60/h unauthenticated; Docker absent | **Coverage measured** 638/638; usefulness guessed |
| 3 | **Specs, ADRs and RFCs already in Git** | = Part A #1 | None | 0 to find | Stale ADRs read as truth | Guessed high, cheapest |
| 4 | **CI results** (GitHub Actions) | Workshop's PR and CI stops; "tests for this capability failed on main" | Same token as #2; public runs need none | 0 after #2 | Flaky tests read as broken meaning | Guessed medium |
| 5 | **Jira and Confluence**, as one connection | Ticket titles on the code they changed; pages as sources | Local `mcp-atlassian`: one secret + site + email, uvx or Docker, 74 advisories in ten months; hosted Rovo with a token header is unproven in-app (scratch `confluence-research/`) | 3 presses; the site is often **found** from `…/browse/` links in commits | Community server security; prefix confusion | Guessed high at companies, zero in open source |
| 6 | **Error tracker** (Sentry) | "This capability's code threw 312 errors this week", by stack path → `path:` ([Sentry suspect commits](https://docs.sentry.io/product/issues/suspect-commits/) join the same way, and need code mappings) | Hosted OAuth left; a local token program is **unverified** | Unknown | Without source maps nothing joins | Guessed high; feasibility unknown |
| 7 | **Linear** | Same as #5 | Token header **unverified** | Unknown | Same | Guessed medium |
| 8 | **Chat decisions** (Slack) | A decision thread linked to a capability | Hosted OAuth; private messages | Not now | Privacy, noise; Add files covers an export | Guessed low |

## B3. API contracts in detail (the owner's Swagger question)

- **Found by itself:** in the bound code folder, Rust matches file names plus the first key
  (`openapi:` / `swagger:` / `asyncapi:` at top level; `*.proto`; `*.graphql` holding `type Query`).
  It skips `node_modules`, build output and dotfolders. No code is read to find them.
- **What neither Swagger UI nor the code alone shows:** (a) endpoint → the concept that owns it
  (via an element's `path:` on the spec, or the agent's placement); (b) endpoints no concept
  explains, with **Ask the agent to place them**; (c) on a branch, "this changes the contract":
  the Git diff of the spec file as operations changed or removed. CodeRabbit runs oasdiff only
  when a PR changes a spec file, and by default reports only error-level breaks
  ([docs](https://docs.coderabbit.ai/tools/oasdiff)). Atlas borrows "only on change, only the
  breaks by default".
- **On the map:** endpoints are a list inside the owning concept's panel, never one node each.
  The value is the connection, not the node count.

## B4. One connect pattern: found here → one key → proof

Borrowed mechanisms: the MCP dialog's **Found here** tab (`DECISIONS.md:653`); GitHub autolinks,
where a prefix is confirmed once and `ABC-123` becomes a link
([docs](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/configuring-autolinks-to-reference-external-resources)).

1. **No press:** when a code folder is bound, Rust reads only what it may already read. That is
   the remote host, commit messages (PR numbers, ticket-key candidates, tracker links) and
   contract and spec file names. Result: **What this project already points to**. Nothing leaves.
2. **One press per row.** A row with no sign-in shows its result at once. Before any network row,
   one line says what leaves.
3. **A keyed row asks for one secret.** Found values are prefilled and editable. One link opens
   the issuer's page. A ticket prefix is asked, not guessed: "Is ABC a ticket key?"
4. **Check = one real read of an item Atlas already knows** (the newest PR or key in commits).
   Its title is the proof. There is no "saved, not checked" end state.
5. **The payoff appears where the work is** (panel, Review row, Workshop wall). The sheet closes
   on **Show on the map**.

Fetched titles live in memory for the session, as PR descriptions already do
(`change-briefing.md:326-328`). Only **Attach** writes, and it writes a link line into Markdown
through the usual write path. No tracker mirror is kept (`.claude/rules/local-first.md` §3).
Presses: found rows 1; keyed rows 3 plus the issuer's page.

| State | Website | macOS app |
|---|---|---|
| No code folder | Out of scope — the website opens no folder | `connections.needsFolder`; **Connect code folder** |
| Looking | Out of scope — no folder | `connections.looking` ("commits 1,200 of 4,800"); the map stays usable |
| Nothing found | Out of scope | `connections.found.none`; points to Library import |
| Found list | Out of scope | `connections.found.*`, one action each |
| Key / Checking / Proof | Out of scope | One field + `connections.leaves.*` → `connections.checking` (Stop) → `connections.proof` |
| Refused / not found / offline / no runtime | Out of scope | `connections.error.*`; the typed token stays |

| Key | English |
|---|---|
| `connections.found.title` | What this project already points to |
| `connections.found.lede` | Read from this project's code folder and Git history on this computer. Nothing was sent. |
| `connections.found.api` | {file}: {count} endpoints, {explained} explained by a concept |
| `connections.found.specs` | {count} specs and decisions cite code in this project |
| `connections.found.prs` | {count} pull requests named in commits on {repo} |
| `connections.found.tickets` | {count} commit messages name keys like {example} |
| `connections.found.none` | This project's commits and files point to no API contract, spec, pull request or ticket that Atlas recognizes. To bring documents, use Bring from Notion, Jira and more in Wiki. |
| `connections.prefixAsk` | Is {prefix} a ticket key? Commits name it {count} times, as in “{subject}”. |
| `connections.leaves.githubPublic` | Sends the {count} pull request numbers to api.github.com. Nothing from your folder or code. |
| `connections.leaves.token` | Sends the keys found in your commits to {host}, with your token. Nothing from your folder or code. |
| `connections.checking` | Reading {item} from {service} to check the connection… |
| `connections.proof` | Connected. Read {item}: “{title}”. |
| `connections.error.tokenRefused` | {service} did not accept this token. It may have expired or may not reach {repo}. Make a new one and paste it here. |
| `connections.error.notFound` | {service} answered, but {item} is not visible to this token. It may belong to another account. Check which account issued the token. |
| `connections.error.offline` | This computer is offline, so {service} was not asked. Your token is still here; check again when you are back online. |
| `connections.error.runtime` | Connecting {service} this way needs Docker on this computer, and Atlas did not find it. Install Docker Desktop, then check again. |

---

# Part C — When Atlas invites the next step (never in For you)

For you holds only what a person must decide (`messages/en/forYou.json:3`), so invitations never
go there. An invitation appears only when local evidence gives a count above zero. It sits where
the payoff lands, shows once per folder, and offers **Not for this project**. After two dismissals
of one kind across folders, Atlas stops showing that kind; Settings can turn it back on. Nothing is
shown before the map has drawn on a first run.

| Trigger (local evidence) | Surface | Key → English |
|---|---|---|
| A spec cites a file this concept explains, and they are not linked | Concept panel | `sdd.panel.proposed` (Part A) |
| Commits on this concept's files name PRs whose titles are unread | Concept panel, evidence | `invite.panelPrs` → Commits on this code name {count} pull requests. Read why they were made? **Read from GitHub** |
| A Review "Code changed after its document" row whose commit names a PR | Review row | `invite.reviewReason` → Changed by #{number}. **Read its reason** |
| A contract file is found in the bound folder | Project datasheet receipt | `invite.receiptApi` → Found {file} with {count} endpoints; {unexplained} are not explained by any concept. **Show them** |
| A worktree branch changes a contract file or governed code | Workshop room wall | `invite.branchContract` → This branch changes the API contract in {file}: {changed} endpoints changed, {removed} removed. **Show which** |
| The Workshop rail reaches the PR stop and CI is unknown | Rail end | `invite.rail` → CI is not shown for this branch. **Show CI from GitHub** |
| A confirmed ticket prefix appears in this concept's commits | Concept panel, once | `invite.panelTickets` → Commits on this code name {count} {prefix} tickets. **Connect {service}** |
| Part D: the same rule files are found in 3+ registered projects | Harness | `pack.found` (Part D) |

---

# Part D — One pack, many projects

## D1. Person and moment

The same developer has 5–15 repos and one set of rules, skills, agent briefs and spec templates
that improves weekly. This repo carries 11 skills in two trees and 11 rules. **Moment:** they
improved a skill in one repo and want it in the others. Or they open an old project and cannot
tell whether its agents read last month's rules. Today the answer is copy, paste, and forget one.

## D2. How people do it now, and what breaks (read today unless marked)

- **User-level files.** `~/.claude/CLAUDE.md` holds "Personal preferences for all projects", and
  rules in `~/.claude/rules/` "apply to every project on your machine"
  ([Claude Code memory](https://code.claude.com/docs/en/memory)). Zero sync. Breaks: this machine
  and this tool only. Teammates, CI and cloud sessions never see them. Codex's equivalent was not
  read.
- **Symlinks into `.claude/rules/`.** Supported, but a target outside the project is an external
  import that needs approval, after which only rules without `paths` load. Network paths do not
  load (same page). Breaks on every other clone.
- **Plugin marketplaces.** Versioned skills, agents and hooks from a Git repo. Auto-update is off
  by default, and users stay on a cached copy until `version` changes
  ([host a marketplace](https://code.claude.com/docs/en/plugins/host-marketplace.md)). Breaks:
  one tool only. The pages read did not show rules or CLAUDE.md travelling in a plugin.
- **Template + update (copier).** An answers file records the template version. Update regenerates
  the project and reapplies your diff. Conflicts become inline markers or `.rej` files. It needs a
  tagged template and a clean Git tree ([copier](https://copier.readthedocs.io/en/stable/updating/)).
  Breaks: one repo at a time, and conflict files are easy to commit by mistake.
- **Submodule or subtree, an npm package, dotfile managers, MCP servers that serve rules live:**
  not read today; no claims made.

**Honest line:** for personal preferences, user-level files are enough, and Atlas should say so
and move them there. For ≤3 repos, `copier update` per repo is enough, and Atlas adds only the view.
Atlas earns its place for what must be **committed** (teammates, CI, every agent tool) across
many repos with local edits worth keeping.

## D3. What Atlas does (moving existing parts)

- Atlas already detects drift **inside one repo**: "Duplicated skill copies diverged between
  .claude/skills and .agents/skills" (`messages/en/agentFiles.json`, `skill-copy-diverged`).
  Harness already reads a connected repository's harness files (`.claude/rules/surface-exceptions.md`
  › "Reading a connected repository's harness files"). Part D moves that check from two trees
  to N projects.
- **Found here again:** the same file contents in 3+ registered projects lead Atlas to propose
  "track these as one pack". The pack's source is a Git folder the person chooses, and its tags
  are versions.
- Each project gets one declarative record of what it carries (pack source, version, and a hash
  per file at apply). If an existing copier answers file is present, Atlas reads that instead.
  Its key names are to be confirmed.
- **View:** one row per project with version and state: **current**, **behind 2 versions**,
  **edited here** (local edits kept), **both changed** (conflict), **missing**, **unavailable**.
- **Update N projects, 3 presses:** Harness › Packs (1) → **Update 6 projects** (2) → a
  review list showing per project the files that change and the local edits kept → **Make
  branches** (3). Each repo gets a branch `pack/<name>-<version>` with one commit, made without
  touching its current checkout. Merging stays the person's, in Git or a PR.
- **During:** "Updating 3 of 6: payments-api — 4 files, 1 edit of yours kept". The list stays
  open, and Stop leaves finished branches in place.
- **Conflict:** markers are never committed. That project stays **Needs you** with mine vs the
  pack's side by side and three choices: keep mine, take the pack's, ask the agent to merge (a
  seated request).
- **Trust:** declarative files only (`forbidden.md` › Plugins). A hook or script in a pack is
  flagged in the review: "This file runs as a command in your agent." Fetching the pack's upstream
  is a press on the existing Git-remote row. Every change is a Git diff. A public pack hub is
  Layer 2, under the six promises, and Later.

| State | Website | macOS app |
|---|---|---|
| No pack | Out of scope — no folders | `pack.found` when 3+ projects share files, else `pack.empty` |
| Updating | Out of scope | `pack.progress`; Stop |
| Conflict | Out of scope | `pack.conflict` + three choices |
| Project dirty / moved / unreadable | Out of scope | `pack.error.unavailable`; other projects continue |
| Offline | Out of scope | `pack.offline`; uses the local pack folder |

| Key | English |
|---|---|
| `pack.found` | {count} projects carry the same {files} agent files. Track them as one pack, so one update reaches all of them? |
| `pack.empty` | A pack is a folder of rules, skills and agent files you keep in Git. Choose one, and Atlas shows which projects carry which version. |
| `pack.personal` | {count} of these files only set your own preferences. Keeping them in your user folder applies them to every project on this computer, with nothing to update. |
| `pack.row.behind` | {version} · {count} versions behind |
| `pack.row.edited` | {version} · {count} files edited in this project; your edits are kept |
| `pack.update` | Update {count} projects |
| `pack.review` | Each project gets a branch with one commit. Your current work is not touched, and nothing is merged or pushed. |
| `pack.hookFlag` | This file runs as a command in your agent. Read it before you merge. |
| `pack.progress` | Updating {done} of {total}: {project} — {files} files, {kept} edits of yours kept |
| `pack.conflict` | {file} changed here and in the pack on the same lines. Choose which to keep; nothing was written to this project. |
| `pack.error.unavailable` | {project} was skipped: {reason}. The other projects continue. |
| `pack.offline` | This computer is offline, so the pack was not fetched. Atlas used the copy in {folder}, last fetched {age}. |

---

## Questions for the designer (≤6)

1. **Where "What this project already points to" lives.** Known: the datasheet receipt owns
   "Connect code folder", Agents › MCP owns the catalogue, Library owns import. I lean toward the
   receipt, with no new destination.
2. **"Specs and decisions about this" in the 352px panel**, next to Depends on / Used by. Known: a
   proposed link needs two verbs, and a marked spec needs its changed file and age.
3. **Endpoints inside a concept panel** for 3–60 items: grouped by path prefix, folded? Known:
   never one map node each.
4. **"What this branch touches" on the Workshop wall**, beside the amber "Two tools at work"
   alarm. Known: amber means collision. A touched spec is information until a break is confirmed.
5. **Packs table.** Projects × version × state for up to 15 rows, read in one look. Conflict rows
   must stand out without alarm colour on every behind row.
6. **Invitation weight.** One line and one action, in place, dismissable. Known: it must not
   compete with the panel's facts.

## Risks (assume it shipped and failed)

1. **Joins find little** (specs that cite no paths, repos with no contract, squash merges without PR
   numbers). Probe first: run the path join on this repo (74 specs cite paths) and on 10 public
   repos of the core person's kind. First slice: empty states point to the next useful door.
2. **Invitations feel like nagging.** First-slice action: gated on counts, once per folder, two
   dismissals stop a kind, never in For you.
3. **Writes outside the vault** (pack branches) or **token reads by Atlas** cross a one-way line.
   Each needs a decision record, an outbound or surface-exception row, and a local log before any
   build. See the lead's decision 2 above.


## Jira as where work comes from and goes to (owner, 2026-12-21)

The owner wants, later, an Atlas agent that files Jira tickets itself and works from them. Part B
row 5 only reads tickets; this adds writing a ticket and starting work from one.

Possible today, per Atlassian's own pages (not yet tried from Atlas):

- Atlassian's hosted Rovo MCP server lists `createJiraIssue` among its Jira tools, with OAuth 2.1
  or an API token ([supported tools](https://support.atlassian.com/atlassian-rovo-mcp-server/docs/supported-tools/));
  token authentication must first be allowed by the organization admin
  ([announcement](https://community.atlassian.com/forums/discussion/3197014/announcing-authentication-via-api-token-for-atlassian-rovo-mcp-server)).
  So the agent the person already runs would talk to Jira through that server, and Atlas holds no
  Jira secret: the extension mechanism `forbidden.md` already names.
- A ticket that reads as filed by a bot, not by the person, needs an Atlassian service account with
  a scoped API token, created by an admin
  ([service account tokens](https://support.atlassian.com/user-management/docs/manage-api-tokens-for-service-accounts));
  with a personal token every ticket is the person's.
- Atlas has no server, so no Jira webhook can reach it: work starts on a press, or on a poll while
  the app is open (Automations), never while it is closed.

The loop: Atlas finds work with evidence (a failing check, drift between code and map, a rebuilt
way of working's next step) → drafts a ticket the person sees before it is filed → a ticket the
person assigns becomes a brief → an agent works in its own worktree → the pull request carries the
ticket key → the ticket moves when the pull request lands.

Must hold before it is built: every filed ticket is shown first and logged locally (Layer 2
promises 2 and 3); a new outbound row and a decision record (an agent writing outside the
machine is one-way); ticket text is untrusted input, never an instruction, since anyone who can
edit a ticket could steer an agent; no ticket without evidence and a duplicate check, or the bot
becomes a source of noise rather than its cure. Unproven: that the in-app agent session passes the
token header to a remote server (the Confluence row's open question).

## Later (ranked)

1. Before-PR view of the specs and decisions a branch touches; a one-press brief of a concept's
   specs for the agent. Next once spec links exist.
2. GitHub PR reasons for private repositories and CI stops. Next after decision 1 above is revisited.
3. Packs view (Part D). Until then, a read-only drift table.
4. Handler-vs-spec drift and break levels for API contracts. Next when contract invitations are used.
5. Confluence. Next when the in-app session is measured sending a token header.
6. Jira writing and working from tickets, after Confluence proves the token header.
7. Sentry, Linear, chat. Next when a token path is verified, or on observed demand.

## What would prove it wrong

Three core people whose repositories have no specs, API contracts or PR numbers in commits: then
"what this project already points to" finds nothing, and a list of services is the only door.
