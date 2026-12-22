---
title: "The first agent in one press: Atlas sets up Claude, the person only signs in"
doc_type: spec
status: draft
area: product
date: 2026-12-20
decisions: []
---

# The first agent in one press

Owner, 2026-12-20: "make the ACP connection itself very easy from the start; what must go through
the person must, but make even that easier"; "one person can do everything — simple, accurate, fast."

## Person and moment

- **Who** (decision 1c8b10e1): a developer who hands changes to Claude Code or Codex and opens
  Atlas's chat to ask about a folder. Their Claude Code may live in a terminal or nowhere on this
  Mac (a Codex user trying Claude, a new laptop).
- **Stress test:** the walkthrough's novice, who has never opened a terminal (an assumption,
  `walkthrough.md:19-25`).
- **Moment.** First dock or Agents open; they want an answer within a minute and do not yet know
  a program, a runtime and a paid account stand in between.
- **Observed.** A faked-runtime walkthrough with captures; the installed app, real installs and
  real sign-in were not walked (`walkthrough.md:14-17`). Criterion 1 walks them.
- **Remembered for:** one press and one sign-in, and the agent answers here.
- **Two people.** First visit: one recommended card, one button, the account needed, what installs.
  Daily: no card, the chat opens. Doctor rows, commands and registry facts sit under **Details**.

## Today

- With the CLI missing, the main action is **How to install**, which opens a GitHub README.
  The in-app install appears only after the small **Check connection**
  (`walkthrough.md:40`; `src/views/agents/model/agent-paths.ts:121-128` sends `cli-missing` to
  `installGuide` for guarded runtimes; `src/features/acp-doctor/ui/use-agent-doctor.tsx:396-420`
  offers **Install in this app**).
- The comment at `agent-paths.ts:126-127` is stale. Decision (88) (`docs/DECISIONS.md:2210-2216`)
  lets the app install an agent CLI when the person presses, the exact command shows first, it
  lands in an app-only location, and the version is pinned. `src-tauri/src/acp/install/cli.rs:8-15`
  pins `@anthropic-ai/claude-code@2.1.237` and `@openai/codex@0.148.0` under
  `<app-data>/managed-node`.
- **Node** is not in `cli.rs`; decision (89) covers it (`docs/DECISIONS.md:2201-2208`;
  `surfaces.md:146-151`). The app fetches pinned v24.22.1 with its hash into an app-only folder,
  on a press (`src-tauri/src/acp/install/node.rs:10-40`; 53 MB on Apple silicon). No new decision.
- Node missing turns one fix into two small buttons and two unordered commands (`walkthrough.md:38`).
- Only Claude signs in for the app's folder; Codex's sign-in "stays in the terminal"
  (`src-tauri/src/acp/doctor.rs:79-81`). Sign-in shows in three places (`walkthrough.md:41`).
- The dock asks a newcomer to pick Claude Code ("on the account you use in your terminal"), an
  API key or a local model (`messages/en/vaultAgentPanel.json:105-113`).
- No screen says before install that a provider account is needed (`walkthrough.md:45-47`).
  Claude Code "requires a Pro, Max, Ultra, Team, Enterprise, or Console account. The free
  claude.ai plan does not include Claude Code access"
  ([Claude Code setup](https://code.claude.com/docs/en/setup)).
- "On this computer 2" sits beside "Not found on this computer" (`messages/en/agents.json:207,299`);
  "ACP wrapper for Anthropic's Claude" shows untranslated (`src-tauri/src/acp-registry.json:9`).
- The downloads already have outbound rows `tool-downloads` and `adapter-packages`
  (`src/widgets/app-settings-menu/model/outbound-paths.ts:72-84`).

## Patterns that already worked

1. **Atlas's one-press model download** (`docs/features/library/workspace.md:97-130`): size
   stated, one press, progress, "sends nothing from the folder". Borrowed whole.
2. **Codex browser sign-in** ([OpenAI auth](https://learn.chatgpt.com/docs/auth)): `codex login`
   opens a browser and takes the credentials on `localhost:1455`, writing `auth.json` under
   `CODEX_HOME`; device-code login is beta and needs a ChatGPT setting. Fails on a busy port.
   Borrowed: the app's own `CODEX_HOME`, as Claude's folder sign-in does.
3. **Claude Code without a terminal** (the desktop app the setup page names): the browser sign-in
   is the only step outside. Borrowed: no shell, ever.

## Problem and alternatives

The cause is not that the install is missing. It is that the easy path is hidden behind the hard
one, and the steps are shown as diagnostics instead of a plan.

| Option | Value | Cost | Verdict |
|---|---|---|---|
| Status quo: guide link first, install inside Check connection | none | the walk's top blocker | loses |
| Send people to install Claude Code themselves | Anthropic owns updates | terminal; leaves the app | loses for the core person on a new Mac and for any newcomer |
| API key as the first door | no install | Console billing, pasting a key, cost per token | stays under **Other ways** |
| **One card, one consent sheet, sign-in, then the chat opens by itself** | 2 Atlas presses from nothing | a pinned version to keep bumped (88's falsifier) | **chosen** |

**Departure from the owner's idea:** the owner asked for the connection to be easy for every
agent. Recommendation: one recommended agent (Claude) on the first card, with Codex, API key and
local model folded under **Other ways**. Reason: Claude alone can sign in from the app today
(`doctor.rs:79-81`). Falsifier: Codex in-app sign-in passes its probe (build order 2). Then
Codex sits beside Claude on the card.

## Flow

1. When the dock or Agents opens with no chat agent ready, Atlas runs its existing detection
   without a press and shows one card: **Claude can answer here**, three facts (program, Node.js,
   sign-in) found or not, the account line, and **Set up Claude**.
2. When Claude Code is already here and signed in in the terminal, there is no card, and the chat
   opens with no press. Looking for that login only reads; starting the chat copies it into the
   app's folder, and Claude's page in Agent setup says so (`signIn.copied`).
3. When they press **Set up Claude**, one consent sheet lists only the missing steps, in order:
   Node.js (version, source, size, fingerprint check), Claude Code (pinned version, npm), the
   connector, then sign-in. It also gives what leaves and where it lands, with **Show the exact
   commands** folded. **Install** starts everything. **Cancel** changes nothing.
4. While it installs, the card shows step n of m and MB done; Atlas stays usable, and closing the
   dock does not stop it.
5. Then the one action is **Sign in to Claude** (`auth login` under the app's folder, as today).
   The card says it moves on by itself and asks the sign-in status again without a press.
6. When sign-in succeeds, the chat opens with one example question about this folder, under the
   existing line on what leaves (`messages/en/acpChat.json:545`).
7. When a step fails, the card shows one sentence and one action, and nothing half-installed
   stays: a hash mismatch deletes the file, and a failed npm step removes what it added.
8. When the account lacks Claude Code (the agent may look ready and still refuse), the first
   error shows as `error.noAccess`, naming the plans. Detecting it earlier is unverified (Risk 2).
9. **Codex** (under Other ways): once its probe passes, the same card with **Sign in to OpenAI**
   running the pinned `codex login` under the app's own `CODEX_HOME`. Until then, `codex.terminal`
   and no button.

### What the agent may do after the first connection

- **A folder:** it proposes; the grant is always the person's press (`local-first.md` §2).
- **`.mcp.json`:** Atlas writes it as today; an agent's suggestion lands through the permission card.
- **Imports:** it may open the import dialog filled in; a token goes only into the keychain field,
  never into the chat, and the agent never asks for one in text.
- **Installing anything else** (Ollama, another runtime): not from the chat; a new decision first.

## States

Every website cell: "Out of scope — the website runs no agent" (its account line is Later 3).

| State | macOS app: what shows · the one next action |
|---|---|
| Checking | card skeleton with `agentSetup.checking` · none (under 2 s, measured by the probe) |
| Ready | no card; chat opens · type a question |
| Node and Claude Code missing | card, facts `missing` ×2, `account` · **Set up Claude** |
| Claude Code missing, Node found | card, one fact missing · **Set up Claude** (sheet lists 2 steps) |
| Signed out | card, facts found, sign-in `missing` · **Sign in to Claude** |
| Installing | `agentSetup.progress.*`, step n of m, MB · **Stop** (removes what this run added) |
| Waiting for browser sign-in | `agentSetup.signIn.waiting` · **Open the sign-in page again** |
| Sign-in not finished (closed, 10 min) | `agentSetup.signIn.notFinished` · **Sign in to Claude** |
| Fingerprint mismatch | `agentSetup.error.hashMismatch` · **Try again** |
| Download stopped / offline | `agentSetup.error.network` or `.offline` · **Try again** |
| Not enough disk | `agentSetup.error.disk` · **Try again** |
| npm step failed | `agentSetup.error.installFailed` · **Try again**; **Details** shows the output |
| Account without Claude Code | `agentSetup.error.noAccess` · **Open claude.ai** (external, ↗) |
| Unsupported computer | `agentSetup.error.unsupported` · **Other ways** |
| Codex, probe not passed | `agentSetup.codex.terminal` · none in the app |
| Remove, whenever the app holds a program or a sign-in | `agentSetup.remove.body` · **Remove what Atlas installed** |
| Remove refused, a chat works, starts or waits for the person | `agentSetup.remove.busy` with its folder · **Remove what Atlas installed** |
| Remove stopped part-way | `agentSetup.remove.failed`, Rust's words under Details · **Remove what Atlas installed** |

## Copy

Namespace `agentSetup`, written with the build (Korean in the planner's scratch). The registry's
English line moves under Details; the list counts only programs found.

| Key | English |
|---|---|
| `card.title` | Claude can answer here |
| `card.factFound` / `.factMissing`; things `.program` `.runtime` `.signIn` | {thing}: on this computer / {thing}: not yet; Claude Code / Node.js, which Claude Code runs on / Sign-in |
| `card.account` | You need a Claude Pro, Max, Ultra, Team or Enterprise account. The free plan does not include Claude Code. |
| `card.setUp` | Set up Claude |
| `sheet.title` | Set up Claude in Atlas |
| `sheet.lede` | Node.js and Claude Code go into Atlas's own folder, and the connector into npm's cache. Your terminal is not changed. Deleting the app leaves them, your sign-in and your chats on this computer. To delete the programs and sign-in, first press “Remove what Atlas installed” in Agent setup. |
| `sheet.stepNode` | Download Node.js {version} from nodejs.org ({size}) and check that it matches the published file |
| `sheet.stepCli` | Install Claude Code {version} from your npm registry |
| `sheet.stepConnector` | Download the connector that lets Claude Code answer in Atlas ({size}) |
| `sheet.stepSignIn` | Then sign in to Claude in your browser |
| `sheet.leaves` | Downloads come from nodejs.org and your npm registry, and signing in goes to Anthropic. Nothing from your folders is sent. |
| `sheet.commands` | Show the exact commands |
| `sheet.install` / `sheet.cancel` · `card.other` | Install / Cancel · Other ways to answer |
| `progress.step` | Step {n} of {total}: {step} · {done} of {all} MB |
| `checking` | Looking for Claude on this computer… |
| `signIn.action` / `signIn.again` | Sign in to Claude / Open the sign-in page again |
| `signIn.waiting` | Finish signing in in your browser. This moves on by itself when you are done. |
| `signIn.notFinished` | Sign-in did not finish. Claude is installed; sign in when you are ready. |
| `signIn.copied` | Chats here use a copy of your terminal's Claude sign-in. |
| `error.hashMismatch` | The Node.js download did not match the published file, so Atlas deleted it. Nothing was installed. Try again. |
| `error.network` | The download stopped when the connection dropped. Nothing was installed. Try again when you are online. |
| `error.offline` | This computer is offline. Setting up Claude downloads about {size}. Try again when you are online. |
| `error.disk` | Setting up needs {size}, and {free} is free on this disk. Free some space, then try again. |
| `error.installFailed` | Claude Code did not install: {reason}. Atlas removed what it had added. Try again. |
| `error.noAccess` | This Claude account does not include Claude Code. It needs a Pro, Max, Ultra, Team or Enterprise account; change the plan on claude.ai, then sign in again. |
| `error.unsupported` | Atlas cannot set up Claude on this kind of computer yet. Other ways to answer still work. |
| `codex.terminal` | Codex signs in from the terminal for now. Sign in there once, and Atlas uses that sign-in. |
| `remove.action` · `remove.body` | Remove what Atlas installed · Deletes the Claude Code and Node.js Atlas installed, and the sign-in Atlas keeps for Claude. Your past chats stay, and so does the connector in npm's cache. Node.js stays if another agent needs it. A Claude Code you installed yourself, and its sign-in, are not touched. |
| `remove.busy` | Claude is still working in {folder}, or waiting there for your answer. Finish or stop it, then press Remove again. |
| `remove.failed` | Could not remove everything. What is left is still on this computer. Try again. |

## Edge cases

- **Zero:** full sheet. **One:** only sign-in missing, no sheet. **Largest measured:** 53 MB Node
  plus the CLI (its size is unmeasured; the probe measures it).
- **First run:** the card appears on the first dock open. **Hangul:** copy localized; commands as written.
- **Moved or unreadable app folder:** the program reads missing and setup is offered again; a
  Claude Code the person installed stays theirs.
- **Two at once:** a second press in another window joins the running install.
- **Offline:** `error.offline` before start; a drop mid-way gives `error.network` and a clean removal.

## Out of scope

- Ollama or any runtime other than Node (needs a decision); Codex sign-in before its probe;
  device-code login (beta).
- Outbound list changes (the rows exist); auto-updating pins (bumps stay committed, per (88)).
- The novice's first folder and the wiki door (walkthrough items 6, 8, 9): separate specs.

## Build order

1. `chatLaneOf` sends `cli-missing` and `node-missing` to the setup card; fix the stale comment;
   count only found programs.
2. Codex probe, two runs on a Mac without terminal login: pinned `codex login` under the app's
   `CODEX_HOME`, then a session. Pass → decision record, `SIGNS_IN_FOR_A_FOLDER` adds `codex-acp`.
3. One Rust plan (Node, CLI, connector, sign-in) that the sheet shows and the installer runs.
4. Card, sheet, progress, auto-advance after sign-in, the dock's choices folded. 5. Failures, Remove.

## Acceptance criteria

1. **Given** the installed app on a Mac with no Node and no Claude Code, **when** the core person
   opens the dock to ask about a folder, before and after the build, **then** captures and a timed
   recording show each step. Checked by an installed-app walk; recordings go to the PR.
2. **Presses:** from the dock to the first answer on that Mac it takes exactly 2 Atlas presses
   (Set up Claude, Install) plus the provider's sign-in pages. With Claude Code signed in in the
   terminal it takes 0. Checked by counting presses on the walk's recording.
3. **Given** any plan, **when** the sheet's commands are expanded, **then** they equal what the
   installer runs, character for character. Checked by a Rust test over the shared plan.
4. **Given** a sign-in started from the card, **when** the browser sign-in finishes, **then** the
   chat opens within 5 s with no press. Checked by a Vitest with a faked status probe, and the walk.
5. **Given** a tampered Node archive or a dropped connection, **then** the matching error shows,
   nothing remains in the app's install folders, and Try again succeeds after the fix. Remove
   deletes the app's programs and sign-in, keeps past chats and a Node.js another agent runs on,
   and leaves a terminal `claude` unchanged; what it could not delete it says. Checked by Rust
   tests, walk.
6. **Given** Agents on a Mac without the Claude program, **then** no count claims a program the
   detail says is missing, and no English registry text shows in Korean. Checked by a Vitest.
7. **Ten seconds:** a person new to the card, looking for ten seconds on the installed app, can say
   what will be installed, that it stays in Atlas's folder, and that a paid Claude account is
   needed. Passes if 2 of 3 can. Checked by an installed-app walk.
8. **Codex:** on a Mac without terminal Codex login, choosing Codex either signs in within the app
   (probe passed) or shows `codex.terminal`; never a button that cannot finish. Checked by the walk.

## Risks

1. **The pinned Claude Code goes stale** (88's falsifier; the docs show 2.1.3xx, the pin is
   2.1.237). Action: the probe records the pin's age; the release checklist gains a bump check.
2. **A plan without Claude Code shows only at the first answer.** Probe: sign in with a free
   account and record `auth status` and the session's answer; show `noAccess` where it first appears.
3. **Sign-in launched from the app misbehaves** (busy port, no return). Action: **Open the
   sign-in page again**, a 10-minute end state, and the Codex probe before any Codex button.

## Later

1. Codex in-app sign-in after its probe and record. 2. The novice's first folder (walkthrough 9).
3. The download page and guide state the account need, and the guide gets a chapter on chat agents.
4. An API key path in the same card shape, with the key only in the keychain field.

## Owner question

None. Node is inside (89) and the CLI inside (88); only Codex sign-in (build order 2) needs a
record. To reverse, put the guide link back as the main action.

## Revisions

- 2026-12-20: first draft.
- 2026-12-20: steps 1, 3, 4 and 5 built; step 2 (the Codex probe) waits for a Mac
  without a terminal login, so Codex shows `codex.terminal` and no press. Settled
  while building: Install starts the browser sign-in itself, so a Mac with nothing
  takes two Atlas presses (Set up Claude, Install) and Sign in to Claude is the
  press only when the sign-in alone is missing. Sizes are measured per pinned
  version and platform (Node.js 51 MB, the connection tool 146 MB; the Claude Code
  step keeps its line without a size). Offline means every DNS lookup of
  nodejs.org and registry.npmjs.org failed; the disk check needs the download plus
  the unpacked size. Remove deletes the app's Node.js, Claude Code and sign-in
  folder and keeps the connection tool's npx cache and any other package in the
  app's npm prefix. `error.noAccess` waits for Risk 2's probe, since the failure
  it names is not yet known.
- 2026-12-23: Remove and Reconnect keep past chats (they deleted them), delete the
  sign-in first, and stop there when it may still be stored; the reason stays on
  screen. Remove is refused while a chat works, starts or waits, ends idle chats and
  a waiting sign-in itself, keeps a Node.js another agent runs on, and is offered for
  a copied sign-in too. Opening a screen no longer copies the terminal's login; a
  chat start does, except while a sign-in runs, and after a sign-in press only the
  app's folder is asked. The Copy table drops Console and says what deleting the app
  leaves, where the connector goes and that signing in reaches Anthropic.
