---
title: Which agent programs Atlas should host after Claude Code and Codex
doc_type: research
status: current
area: agents
date: 2026-12-25
---

# Which agent programs Atlas should host after Claude Code and Codex

**Question.** Which agent programs beyond Claude Code and Codex should Atlas
host next, and what does each maker's own documentation say about the facts
Atlas needs before it may host one safely?

**Answer.** Add GitHub Copilot CLI first, OpenCode second and Antigravity CLI
third. Each is widely used, takes MCP servers from an ACP client, and has terms
that leave room for a program like Atlas; each also has a way to be told to ask
before edits and commands. None may be trusted from its documentation: all three
have open or recently fixed reports of the asking failing over ACP (S7, S16,
S25), so each needs Atlas's own recording per version first. Goose is fourth. It
is the easiest to inspect, but we found no comparable figure for its use.

How to read the claims:

- **Documented**: the maker's own documentation, change log or terms say it.
- **Seen in source**: read in the program's open code; may change unannounced.
- **Reported**: a user or maintainer wrote it in an issue.
- **Not found**: we looked and did not find it. It does not mean "no".

We ran none of these programs. Nothing here is legal advice.

## 1. What the protocol itself promises

ACP does not make an agent ask. The specification says an agent may request
permission before a tool call, and that a client which cancels must answer open
requests as cancelled (S1). A client may change the mode at any time, also while
the agent works (S2), but the pages read do not say when the change reaches a
call already under way. So "speaks ACP" proves nothing about the gate, and every
point in section 4 has to be recorded.

## 2. The ranking

| | Developers using it (S3) | npm downloads, 17 to 23 December (S4) | Terms for a host | Can the gate be proven? |
|---|---|---|---|---|
| 1. Copilot CLI | 58.7 %, all Copilot products together | 2.37 million | Own licence; running allowed, unmodified bundling under conditions (S10) | By recording only; closed source |
| 2. OpenCode | 13.6 % | 3.97 million | MIT (S11) | By recording and by reading source |
| 3. Antigravity | 16.0 %, app and CLI together | Not on npm | Terms name ACP wrapping as allowed (S20) | By recording only; closed source |
| 4. Goose | Not among the rows read | Not on npm | Apache-2.0 (S29) | By recording and by reading source |

The first figure is the share of 12,255 respondents to a 2026 developer survey
who used the product in the past year. Claude Code stands at 65.5 % and Codex at
29.5 % (S3). Downloads count installs, updates and build machines, not people.
Neither figure counts use over ACP.

**1. GitHub Copilot CLI.** It has the largest audience of the twelve, a
documented ACP server that names custom frontends as a use (S5), and a folder
variable that leaves earlier approvals behind (S6, S8). Risk: the ACP server is
a public preview (S5), and one stable release line ran edits, commands and
deletions without asking (S7).

**2. OpenCode.** It is open source, much used, and has the most detailed ACP page
we read. Risk: its default is to allow everything (S12), so the gate exists only
if Atlas brings its own rules, and Atlas must show that nothing in a repository
loosens them.

**3. Antigravity CLI.** Its terms are the clearest of all for this case (S20),
and it is where Google moved personal Gemini CLI users (S33). Risk: it is closed
source, starts in a mode that edits inside the workspace without asking where
the account has that mode (S21), and an answer in Google's forum, by someone
whose role the page does not show, is narrower than the terms (S24).

**4. Goose.** Its manual mode can be read line by line, and it is the only one
found whose ACP server has a way to pass a question on to the client as a form
(S31); that an MCP server's question takes it still needs a recording. It suits a
first test of the general adapter, because a failure can be traced in its code.

**Next in line.** Kimi Code and Mistral Vibe both have an asking mode, a movable
folder and MCP servers from the client. Their reach looks smaller: 0.24 million
downloads for Kimi Code (S4) and 3.2 % for Vibe (S3).

**Not now.**

| Program | Why |
|---|---|
| Cline | It accepts the client's MCP servers and never uses them, so Atlas's tools would be missing (S40, S41) |
| Amp | The adapter lives in one person's repository, says nothing of a tie to Amp, offers only a default and a bypass mode, and appears never to ask the client (S53) |
| Gemini CLI | Personal plans moved away in June 2026; it now serves organisations and paid keys (S33) |
| Qwen Code | Subagents edit without asking in a trusted folder even when the session is set to ask (S43) |
| Kiro | Its licence page points to a customer agreement we have not read (S52) |
| Cursor | Second only to Copilot in use at 25.5 % (S3), but its site refuses automated reading. A person has to read its ACP page and terms (S54) |

## 3. The facts, program by program

### 3.1 GitHub Copilot CLI

- **Start.** `copilot --acp`, over stdin and stdout, by GitHub. It ends when
  stdin closes (S5). Added in 0.0.397, January 2026 (S9). Documented.
- **Asking.** The manual mode asks for edits, for commands that change things
  and for web addresses (S55). Since 1.0.127, ACP sessions in that mode also ask
  before read-only commands (S9). The other modes are assisted and allow-all;
  the autopilot agent mode is separate (S6). Documented.
- **What can switch it off.** Launch flags, the variable `COPILOT_ALLOW_ALL`,
  a user setting for the assisted mode, and saved approvals in the person's
  folder. A setting can forbid allow-all but not assisted (S6). Repository
  settings cannot set a permission mode (S8), but one line there removes the
  person's own hooks; this is documented and was reported as a defect (S56).
- **Change during a turn.** Not found.
- **Folder.** `COPILOT_HOME` moves settings and state, saved approvals included
  (S6, S8). Documented. Whether the sign-in survives the move was not found.
- **MCP.** Servers from the client over stdio, HTTP and SSE since 1.0.25 (S9).
  Its own structured questions arrive as forms since 1.0.115 (S9). Whether a
  question from an MCP server does: not found.
- **Sign-in.** `copilot login`, in a browser or with a device code (S6). The ACP
  terminal sign-in lets a client open it (S9), and the chat command for signing
  in does not work over ACP (S5). No sentence about other clients was found in
  the AI section of GitHub's terms (S57). Paid business plans have other terms,
  not read.
- **Licence and name.** GitHub's own licence: install and run; pass on
  unmodified copies inside an app that adds substantial function, with the
  licence; no changes; GitHub's marks only to identify the software (S10).

### 3.2 OpenCode

- **Start.** `opencode acp`, protocol version 1, in OpenCode's own repository
  (S11). First version: not found.
- **Asking.** Everything runs unasked by default, except reads of environment
  files (S12). ACP has no approval mode: its mode is the choice of agent (S11).
  Asking comes from rules, where the last match wins and agent rules come last
  (S12). Documented.
- **What can switch it off.** A repository's configuration outranks the
  person's. Seen in source: text given in `OPENCODE_CONFIG_CONTENT` is loaded
  after the repository's files and before the machine's managed settings, and
  another variable leaves project configuration out (S13, S14). So Atlas can
  probably bring rules that win over a repository. It must set them for each
  agent, since agent rules come last. Approvals saved as "always" last and
  belong to the project (S12).
- **Change during a turn.** Not found.
- **Folder.** `OPENCODE_CONFIG_DIR` is documented for version 1 (S15) and seen
  in the version 2 source (S14).
- **MCP.** Servers from the client over stdio and HTTP. They stay for the life
  of the process and are shared by other sessions in that directory (S11), so
  two conversations should not share a process. Seen in source: only OpenCode's
  own questions are passed on as forms, so a question from an MCP server appears
  not to reach the client (S17).
- **Sign-in.** `opencode auth login` in a terminal; a client may open it if it
  declares terminal sign-in (S11). OpenCode's own service terms were not read,
  and a person who signs in to another provider is under that provider's terms.
- **Licence and name.** MIT. A brand page offers logo files and badges (S18);
  its conditions were not read, so use the plain name only.

### 3.3 Antigravity CLI

- **Start.** `agy acp`, protocol version 1, by Google (S22, S58). First version:
  not found.
- **Asking.** `default` asks before files change, and commands follow a second
  setting that asks unless an allow rule covers the action (S21). That second
  setting has a value, `strict`, that asks before every tool even when an allow
  rule matches (S21). Documented for the CLI; whether `strict` holds over ACP is
  not found.
- **What can switch it off.** The CLI starts in `auto` where the account has it,
  and `auto` edits inside the workspace unasked (S21). In which mode an ACP
  session starts is not stated (S58), so Atlas sets `default` itself. The
  person's rules also hold over ACP (S58), so an allow rule of theirs
  stops the asking. Rules are also combined from a project and a shared scope
  (S21); whether a repository can carry them was not found. Users reported saved
  rules, deny rules included, being ignored over ACP (S25). The change log says
  that was fixed (S23), while the issue was open when read.
- **Change during a turn.** The mode can be switched in a session. The effect on
  the next write of a running turn was not found.
- **Folder.** Users name two flags of `agy acp`, `--gemini-dir` and
  `--app-data-dir` (S26). The reference page does not list them (S22). Reported:
  on macOS the sign-in stays one per machine whatever folder is given (S27), and
  a separate folder linked back to the usual one lost plugin data (S28).
- **MCP.** Servers from the client over stdio and HTTP (S23, S58). Reported: a
  question from an MCP server reaches the client only as allow or deny, so a form
  cannot be filled in (S59).
- **Sign-in.** `agy acp --login`, or a sign-in method the client starts (S58).
  The terms forbid using its sign-in inside other software, and allow running
  the unmodified program and "wrapping it with a third-party user interface
  (e.g., via agent client protocol)" (S20). The FAQ agrees (S19). A forum answer
  allows interactive editors but not third-party harnesses on personal logins
  (S24); the page text showed no sign of the author's role. Our reading: a
  conversation a person holds in Atlas fits all three, and unattended runs do
  not clearly fit the third.
- **Licence and name.** Proprietary. The public repository shows no licence, so
  its code was not read. Rules for the logo: not found.
- **Data.** Reported: the telemetry switch does not stop uploads, and
  `--disable-telemetry` does (S60).

### 3.4 Goose

- **Start.** `goose acp`; the documentation describes building an app on it
  (S30). The project belongs to the Agentic AI Foundation (S29).
- **Asking.** The default mode never asks; `approve` asks; `smart_approve` lets a
  model decide (S32). In `approve`, the source requires approval for every tool
  unless a rule of the person always allows it (S34). One box in the
  documentation says only tools judged to write are asked about, which
  contradicts its own table (S32). A recording settles it.
- **What can switch it off.** `GOOSE_MODE`, the configured mode, and a rule per
  tool. Reported: subagents wrote unasked in 1.61.1, which a maintainer could
  not reproduce (S35), and schedules made from an asking session run without
  asking (S36, open).
- **Change during a turn.** Seen in source: the mode is read at each check, so a
  change may hold from the next call (S37). Not proven.
- **Folder.** `GOOSE_PATH_ROOT` moves settings, data and state (S38). Documented.
- **MCP.** Servers over stdio and HTTP. The ACP server has a way to pass a
  question on to the client as a form (S31); that an MCP server's question takes
  it still needs a recording. Goose also loads the person's extensions and the
  project's plugin servers (S31).
- **Sign-in.** The client is told to run `goose configure`; the person brings a
  provider (S31). The provider's terms apply, so a subscription login of another
  maker inside Goose is a separate question.
- **Licence and name.** Apache-2.0; the marks may not suggest endorsement (S39).

### 3.5 The other eight

| | Start and maker | Asks before every edit and command | What can switch it off | Folder | MCP from the client; MCP questions | Sign-in and terms | Licence |
|---|---|---|---|---|---|---|---|
| Kimi Code | `kimi acp`, Moonshot AI (S45) | Default mode asks, but commands proven read-only run unasked; an `ask` rule brings the question back (S46) | User rules; project rules once the workspace is trusted (S47) | `KIMI_CODE_HOME` (S48) | stdio, HTTP, SSE (S45); not found | Terminal sign-in (S45); service terms not read | MIT |
| Mistral Vibe | Separate program `vibe-acp`, Mistral (S49) | Policy `ask`, before any tool; the default lets edits through (S50) | A setting for the default and one per tool; project settings only when trusted (S50) | `VIBE_HOME`, seen in source (S51) | Yes, seen in source (S61); not found | Terminal sign-in, seen in source (S61); service terms not read | Apache-2.0 |
| Cline | `cline --acp`, Cline (S42) | Yes, nothing approved by default (S42) | One option, from the next tool call (S42) | `CLINE_DIR` or a flag (S62) | Accepted, never used (S40, S41); not found | Client may start it (S42); service terms not read | Apache-2.0 |
| Gemini CLI | `gemini --acp`, Google (S63) | `default` asks for writes and commands (S64) | User policies; a flag adds a policy that outranks them (S64) | `GEMINI_CLI_HOME` (S65) | Yes (S63); not found | Other software may not use its sign-in to reach the service directly (S66) | Apache-2.0 |
| Qwen Code | `qwen --acp`, Qwen (S67) | `default` asks, subagents do not (S43) | A project file can set the mode (S43) | `QWEN_HOME` (S44) | Not read; not found | Terms follow the kind of sign-in; no sentence on other clients found (S68) | Apache-2.0 |
| Kiro | `kiro-cli acp`, Amazon (S69) | Untrusted workspace: every command. Usual policy lets some reads through (S69, S70) | The person's rules, kept outside the repository (S70) | Not found (S71) | Yes (S69); not found | `kiro-cli login`; agreement not read (S52) | Proprietary |
| Amp | `amp-acp`, in a personal repository (S53) | Appears not to ask at all (S53) | Bypass mode (S53) | Not found | Not read; not found | `amp login` (S53); no clause on clients found (S72) | Adapter Apache-2.0; Amp proprietary |
| Cursor | `cursor-agent acp`, Cursor (S73) | Unconfirmed: asks when a tool needs approval (S54) | Unconfirmed: an allow list (S54) | Not found | Not found | Unconfirmed: its own login method (S54) | Proprietary |

No mode change inside a running turn is proven for any of these. For Cline the
documentation says its option holds from the next tool call (S42). Rules on
logos were not found for these eight; use plain names.

The older Python Kimi CLI is archived. Host Kimi Code instead: users of the
older one reported that subagents were refused without the client being asked
(S74).

**Left shallow.** Cursor (site closed to agents), Amp, Kiro and Antigravity
(documentation and issues only), Mistral Vibe and Qwen Code (parts). The Gemini
CLI issues were read as one text and otherwise as titles.

## 4. What Atlas must record before trusting one

**For every program**, on the exact version offered to people:

1. An edit, a new file, a deletion, a command and a call to Atlas's own MCP tool
   each ask first, in the mode Atlas sets, and nothing is on disk before the
   answer.
2. The same five from a subagent, and from work that goes on after the turn.
3. The same five in a repository that carries permissive settings, rules, agents
   and hooks of that program, and with permissive settings in the home folder.
4. A mode change during a turn: does the next write follow it?
5. What refusing, cancelling and answering "cancelled" do, and whether a write
   reported as failed is on disk.
6. A question that arrives when no turn is open.
7. The mode after a session is loaded again.
8. The shape of the permission request for an MCP tool: does it name the server,
   the tool and the arguments?
9. What lasting choices are offered, so Atlas never picks one for the person.
10. Whether closing stdin ends every child process.
11. What is sent at the start about the account.

**In addition:**

| Program | Record this too |
|---|---|
| Copilot CLI | The first five cases again on each new version, because the asking has broken twice (S7). A saved approval in the usual folder against a separate `COPILOT_HOME`, and whether the sign-in survives. Start with `COPILOT_ALLOW_ALL` set and see that Atlas clears it. Background work after a cancel, which goes on since 1.0.107 (S9). Never answer a permission request with an error: it was recorded as the person's refusal (S75) |
| OpenCode | Atlas's rules against a repository file and a repository agent that allow everything. An "always" the person saved earlier in a terminal. A subagent's request, dropped in versions before October and December fixes (S16, S76). Two MCP calls from one script, which looked identical to the client (S77). That one refusal also refuses the session's other open requests (S12) |
| Antigravity | The mode straight after a session starts, before Atlas sets it. An allow rule in the person's settings, a deny rule there, and the `strict` value over ACP. A separate folder with the usual sign-in. How a tool of Atlas is shown, since client tools go through one general call (S23). An account with `auto` and a business account without it |
| Goose | A tool that says it only reads, because of the contradiction in the documentation. A subagent's write. A schedule made during the session. An always-allow rule. The project's plugin servers |
| Kimi Code | A command it calls read-only that writes. A turn it starts by itself, and cancelling it (S78). The real mode against the reported one (S79) |
| Mistral Vibe | A tool set to always allow in the settings while the policy is `ask` |
| Cline | Whether Atlas's MCP server is reached at all. Plan mode chosen in the session (S80) |
| Gemini CLI | A policy of Atlas passed by flag, against a permissive one of the person. The mode after loading, which fell back to the launch flag (S81) |
| Qwen Code | A subagent's edit in a trusted folder, and a project file that sets the mode |
| Kiro | The untrusted start flag, and a file edit under it, which the pages do not describe |
| Amp | Whether any permission request reaches the client |
| Cursor | Everything, after a person has read its pages |

## 5. Open projects worth studying

Atlas takes ideas from these, not code. If code is ever adapted, it needs the
file's path and licence under the repository's rules.

- **T3 Code** (MIT). One package per agent it knows well, and one general package
  for any ACP agent. Shared code reads what an adapter declares and never the
  agent's name; a missing permission mode is not imitated; adapters are proven
  with recorded sessions (S82). It lets a client add any agent from the ACP
  registry (S83).
- **Vibe Kanban** (Apache-2.0, Rust). One file per agent behind one trait, with a
  list of capabilities, an availability check, and approvals passed in as a
  service (S84). Its Copilot file turns allow-all off through the session option
  (S85). The closest to Atlas in language.
- **acpx** (MIT). A page per agent, a draft suite of conformance cases (S86), and
  two rules for permissions: an unknown option cancels, and a late answer cannot
  approve (S87).
- **CodeCompanion.nvim** (Apache-2.0). One small file per ACP agent (S88); a
  measure of how little an adapter needs when it does not judge.
- **Goose** (Apache-2.0) also hosts other agents over ACP. Reported: it once
  started Gemini CLI with everything approved, whatever mode was set (S89). A
  warning about launch flags hidden in an adapter.

Claude-squad, Zed, Paseo, minion-code, corust-agent, agent-shell and toad were
left out because of their licences.

**What this suggests for Atlas (our inference).** Keep one small file of facts
per program: start command, folder variable, asking mode, variables to clear,
rules to inject, sign-in command, and the versions recorded. A program or
version without a recording stays listed but not offered. The judge stays the
same for all.

## What stays unconfirmed

- Every behaviour above. The recordings of section 4 settle them.
- Whether OpenCode's injected rules win over a repository's agent. The order was
  read in source, not tried.
- Whether Antigravity's unattended use is allowed on personal logins. The FAQ
  and the forum answer differ (S19, S24). Google settles it in writing.
- How many people use Copilot CLI and the Antigravity CLI rather than the whole
  product. The survey does not separate them (S3).
- How many people use Goose. Only repository stars were seen.
- Everything about Cursor (S54). A person reads its ACP page and terms.
- The terms for Copilot business plans, the AWS agreement behind Kiro, and the
  service terms of Kimi, Mistral, Cline and OpenCode.
- A second survey refused us (S90).

## Sources

Repository files were read on the main branch (OpenCode: `dev`) and carry no
date of their own. GitHub issues show their opening date and their state on the
day of reading.

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [ACP: tool calls](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/protocol/v1/tool-calls.mdx) | Agent Client Protocol, undated | 2026-12-25, part | Apache-2.0 | Asking is optional; cancelled answers are required | ours | rule |
| S2 | [ACP: session modes](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/protocol/v1/session-modes.mdx) | Agent Client Protocol, undated | 2026-12-25, part | Apache-2.0 | The mode may change at any time | ours | rule |
| S3 | [Developer Survey 2026, AI chapter data](https://github.com/StackExchange/Survey/blob/main/packages/archive/2026/json/ai.json) | Stack Exchange Inc., 2026 | 2026-12-25, part, api | ODbL 1.0, contents DbCL 1.0; attribution: Stack Overflow Developer Survey, Stack Exchange Inc. | Shares of coding agents used in the past year | ours | measured |
| S4 | [npm download counts](https://api.npmjs.org/downloads/point/last-week/opencode-ai) | npm, 2026-12-23 | 2026-12-25, part | Public counts; no licence seen; figures only | One week of downloads, one address per package | ours | measured |
| S5 | [Copilot CLI: ACP server](https://github.com/github/docs/blob/main/content/copilot/reference/copilot-cli-reference/acp-server.md) | GitHub, undated | 2026-12-25, full, api | CC-BY-4.0 | Start, preview status, custom frontends | ours | rule |
| S6 | [Copilot CLI: command reference](https://github.com/github/docs/blob/main/content/copilot/reference/copilot-cli-reference/cli-command-reference.md) | GitHub, undated | 2026-12-25, part, api | CC-BY-4.0 | Modes, variables, login | ours | rule |
| S7 | [copilot-cli issue 4537](https://github.com/github/copilot-cli/issues/4537) | Users and a GitHub member, 2026-08-20 | 2026-12-25, part, api | GitHub terms; facts only | ACP stopped asking; checked as fixed in 1.0.105 | ours | measured |
| S8 | [Copilot CLI: folder reference](https://github.com/github/docs/blob/main/content/copilot/reference/copilot-cli-reference/cli-config-dir-reference.md) | GitHub, undated | 2026-12-25, part, api | CC-BY-4.0 | Saved approvals; what a repository may set | ours | rule |
| S9 | [Copilot CLI: change log](https://github.com/github/copilot-cli/blob/main/changelog.md) | GitHub, undated | 2026-12-25, part, api | GitHub's own licence; facts only | Versions of the ACP features | ours | asserted |
| S10 | [Copilot CLI: licence](https://github.com/github/copilot-cli/blob/main/LICENSE.md) | GitHub, undated | 2026-12-25, full, api | GitHub's own licence; ideas only | Running, bundling and marks | ours | rule |
| S11 | [OpenCode: ACP](https://github.com/anomalyco/opencode/blob/dev/services/site/src/docs/content/cli/acp.mdx) | OpenCode, undated | 2026-12-25, full, api | MIT | Start, sign-in, modes, MCP servers | ours | rule |
| S12 | [OpenCode: permissions](https://github.com/anomalyco/opencode/blob/dev/services/site/src/docs/content/permissions.mdx) | OpenCode, undated | 2026-12-25, full, api | MIT | Allow by default; order of rules | ours | rule |
| S13 | [OpenCode: loading of settings](https://github.com/anomalyco/opencode/blob/dev/packages/core/src/config.ts) | OpenCode, undated | 2026-12-25, part, api | MIT | Injected text loads after project files | ours | asserted |
| S14 | [OpenCode: server process](https://github.com/anomalyco/opencode/blob/dev/packages/cli/src/server-process.ts) | OpenCode, undated | 2026-12-25, part, api | MIT | Variables it reads | ours | asserted |
| S15 | [OpenCode version 1: CLI](https://github.com/anomalyco/opencode/blob/dev/services/site/src/docs/v1/content/cli.mdx) | OpenCode, undated | 2026-12-25, part, api | MIT | Variables documented for version 1 | ours | rule |
| S16 | [opencode issue 48232](https://github.com/anomalyco/opencode/issues/48232) | A user, 2026-09-09 | 2026-12-25, part, api | GitHub terms; facts only | Subagent requests dropped; closed 2026-10-06 | ours | asserted |
| S17 | [OpenCode: ACP forms](https://github.com/anomalyco/opencode/blob/dev/packages/cli/src/acp/elicitation.ts) | OpenCode, undated | 2026-12-25, part, api | MIT | Which questions are passed on | ours | asserted |
| S18 | [OpenCode: brand page content](https://github.com/anomalyco/opencode/blob/dev/services/site/src/lib/brand-content.ts) | OpenCode, undated | 2026-12-25, part, api | MIT | Logos and badges are offered | ours | asserted |
| S19 | [Antigravity: FAQ](https://antigravity.google/docs/faq/) | Google, undated | 2026-12-25, part | No open licence seen; ideas only | Unmodified use through supported interfaces is allowed | ours | rule |
| S20 | [Antigravity: terms](https://antigravity.google/terms) | Google, undated | 2026-12-25, part | No open licence seen; ideas and a short quote only | Section 6 on third-party software | quoted | rule |
| S21 | [Antigravity: settings](https://antigravity.google/docs/settings/) | Google, undated | 2026-12-25, part | No open licence seen; ideas only | Modes and the tool permission setting | ours | rule |
| S22 | [Antigravity CLI: reference](https://antigravity.google/docs/cli/reference) | Google, undated | 2026-12-25, part | No open licence seen; ideas only | The ACP command; two flags are missing | ours | rule |
| S23 | [Antigravity CLI: change log](https://github.com/google-antigravity/antigravity-cli/blob/main/CHANGELOG.md) | Google, undated | 2026-12-25, part, api | No licence seen; facts only | ACP fixes to rules, subagents, MCP | ours | asserted |
| S24 | [Forum: ACP compliance question](https://discuss.ai.google.dev/t/an-acp-service-compliance-question/200200) | Forum members, 2026-11-13 | 2026-12-25, part | No licence seen; facts only | Editors yes, harnesses on personal logins no | ours | asserted |
| S25 | [antigravity-cli issue 1785](https://github.com/google-antigravity/antigravity-cli/issues/1785) | A user, 2026-11-23 | 2026-12-25, part, api | GitHub terms; facts only | Deny rules ignored over ACP; open | ours | asserted |
| S26 | [antigravity-cli issue 1929](https://github.com/google-antigravity/antigravity-cli/issues/1929) | A user, 2026-11-26 | 2026-12-25, part, api | GitHub terms; facts only | Flags of the ACP command | ours | asserted |
| S27 | [antigravity-cli issue 1833](https://github.com/google-antigravity/antigravity-cli/issues/1833) | A user, 2026-11-25 | 2026-12-25, part, api | GitHub terms; facts only | One sign-in per machine | ours | asserted |
| S28 | [antigravity-cli issue 2482](https://github.com/google-antigravity/antigravity-cli/issues/2482) | A user, 2026-12-11 | 2026-12-25, part, api | GitHub terms; facts only | Plugin data lost with a linked folder | ours | asserted |
| S29 | [Goose: README](https://github.com/aaif-goose/goose/blob/main/README.md) | Agentic AI Foundation, undated | 2026-12-25, part, api | Apache-2.0 | Licence and owner | ours | rule |
| S30 | [Goose: ACP](https://github.com/aaif-goose/goose/blob/main/documentation/docs/oi-kit/acp/index.md) | Agentic AI Foundation, undated | 2026-12-25, full, api | Apache-2.0 | Building an app on it | ours | rule |
| S31 | [Goose: ACP server](https://github.com/aaif-goose/goose/blob/main/crates/goose/src/acp/server.rs) | Agentic AI Foundation, undated | 2026-12-25, part, api | Apache-2.0 | MCP servers, questions, sign-in | ours | asserted |
| S32 | [Goose: permission modes](https://github.com/aaif-goose/goose/blob/main/documentation/docs/guides/managing-tools/goose-permissions.md) | Agentic AI Foundation, undated | 2026-12-25, full, api | Apache-2.0 | Modes and the contradiction | ours | rule |
| S33 | [Gemini CLI: README](https://github.com/google-gemini/gemini-cli/blob/main/README.md) | Google, undated | 2026-12-25, part, api | Apache-2.0 | Personal plans moved to Antigravity CLI | ours | asserted |
| S34 | [Goose: permission check](https://github.com/aaif-goose/goose/blob/main/crates/goose/src/permission/permission_inspector.rs) | Agentic AI Foundation, undated | 2026-12-25, full, api | Apache-2.0 | Manual mode asks for every tool without a saved rule | ours | asserted |
| S35 | [goose issue 13911](https://github.com/aaif-goose/goose/issues/13911) | A user and a collaborator, 2026-11-29 | 2026-12-25, part, api | GitHub terms; facts only | Subagent writes unasked; closed, not reproduced | ours | asserted |
| S36 | [goose issue 14455](https://github.com/aaif-goose/goose/issues/14455) | A user, 2026-12-22 | 2026-12-25, part, api | GitHub terms; facts only | Schedules run unasked; open | ours | asserted |
| S37 | [Goose: tool approval](https://github.com/aaif-goose/goose/blob/main/crates/goose/src/agents/state_machine/tool_approval.rs) | Agentic AI Foundation, undated | 2026-12-25, part, api | Apache-2.0 | The mode is read at each check | ours | asserted |
| S38 | [Goose: environment variables](https://github.com/aaif-goose/goose/blob/main/documentation/docs/guides/environment-variables.md) | Agentic AI Foundation, undated | 2026-12-25, part, api | Apache-2.0 | `GOOSE_MODE`, `GOOSE_PATH_ROOT` | ours | rule |
| S39 | [Goose: custom distributions](https://github.com/aaif-goose/goose/blob/main/CUSTOM_DISTROS.md) | Agentic AI Foundation, undated | 2026-12-25, part, api | Apache-2.0 | Use of the marks | ours | rule |
| S40 | [Cline: ACP agent](https://github.com/cline/cline/blob/main/apps/cli/src/acp/acpAgent.ts) | Cline, undated | 2026-12-25, part, api | Apache-2.0 | The client's MCP servers are stored only | ours | asserted |
| S41 | [cline issue 15716](https://github.com/cline/cline/issues/15716) | A user, 2026-11-13 | 2026-12-25, full, api | GitHub terms; facts only | The same, reported; open | ours | asserted |
| S42 | [Cline: ACP](https://github.com/cline/cline/blob/main/docs/usage/acp.mdx) | Cline, undated | 2026-12-25, full, api | Apache-2.0 | Asking, sign-in, option for approval | ours | rule |
| S43 | [Qwen Code: approval modes](https://github.com/QwenLM/qwen-code/blob/main/docs/users/features/approval-mode.md) | Qwen, undated | 2026-12-25, part, api | Apache-2.0 | Default mode, subagents, project setting | ours | rule |
| S44 | [Qwen Code: settings](https://github.com/QwenLM/qwen-code/blob/main/docs/users/configuration/settings.md) | Qwen, undated | 2026-12-25, part, api | Apache-2.0 | `QWEN_HOME` | ours | rule |
| S45 | [Kimi Code: ACP](https://github.com/MoonshotAI/kimi-code/blob/main/docs/en/reference/kimi-acp.md) | Moonshot AI, undated | 2026-12-25, full, api | MIT | Start, MCP servers, sign-in | ours | rule |
| S46 | [Kimi Code: interaction](https://github.com/MoonshotAI/kimi-code/blob/main/docs/en/guides/interaction.md) | Moonshot AI, undated | 2026-12-25, part, api | MIT | Modes; read-only commands run unasked | ours | rule |
| S47 | [Kimi Code: settings files](https://github.com/MoonshotAI/kimi-code/blob/main/docs/en/configuration/config-files.md) | Moonshot AI, undated | 2026-12-25, part, api | MIT | User and project rules | ours | rule |
| S48 | [Kimi Code: variables](https://github.com/MoonshotAI/kimi-code/blob/main/docs/en/configuration/env-vars.md) | Moonshot AI, undated | 2026-12-25, part, api | MIT | `KIMI_CODE_HOME` | ours | rule |
| S49 | [Mistral Vibe: ACP](https://github.com/mistralai/mistral-vibe/blob/main/docs/acp-setup.md) | Mistral AI, undated | 2026-12-25, full, api | Apache-2.0 | A separate program | ours | rule |
| S50 | [Mistral Vibe: safety](https://docs.mistral.ai/vibe/code/safety-approvals-permissions) | Mistral AI, undated | 2026-12-25, part | No licence seen; ideas only | Approval policies and settings | ours | rule |
| S51 | [Mistral Vibe: home folder](https://github.com/mistralai/mistral-vibe/blob/main/vibe/utils/vibe_home.py) | Mistral AI, undated | 2026-12-25, full, api | Apache-2.0 | `VIBE_HOME` | ours | asserted |
| S52 | [Kiro: licence](https://kiro.dev/license/) | Amazon, undated | 2026-12-25, part | AWS Customer Agreement; ideas only | Under which agreement it falls | ours | rule |
| S53 | [amp-acp: README](https://github.com/tao12345666333/amp-acp/blob/main/README.md) | amp-acp project, undated | 2026-12-25, part, api | Apache-2.0 | Adapter in a personal repository, two modes; a code search found requests only in tests | ours | asserted |
| S54 | [Cursor: ACP](https://cursor.com/docs/cli/acp) | Cursor, undated | 2026-12-25, search result | Terms forbid automated reading; page not opened | Unconfirmed statements on asking and login | ours | asserted |
| S55 | [Copilot CLI: allowing tools](https://github.com/github/docs/blob/main/content/copilot/how-tos/copilot-cli/use-copilot-cli/allowing-tools.md) | GitHub, undated | 2026-12-25, full, api | CC-BY-4.0 | What the manual mode asks about | ours | rule |
| S56 | [copilot-cli issue 5756](https://github.com/github/copilot-cli/issues/5756) | A user, 2026-12-13 | 2026-12-25, part, api | GitHub terms; facts only | A repository line removes the person's hooks; open | ours | measured |
| S57 | [GitHub Terms of Service](https://github.com/github/docs/blob/main/content/site-policy/github-terms/github-terms-of-service.md) | GitHub, 2026-04-27 | 2026-12-25, part, api | CC-BY-4.0 | Section J on AI features | ours | rule |
| S58 | [Antigravity CLI: ACP](https://antigravity.google/docs/cli/acp) | Google, undated | 2026-12-25, part | No open licence seen; ideas only | MCP servers and sign-in methods | ours | rule |
| S59 | [antigravity-cli issue 2250](https://github.com/google-antigravity/antigravity-cli/issues/2250) | A user, 2026-12-05 | 2026-12-25, part, api | GitHub terms; facts only | MCP questions become allow or deny; open | ours | asserted |
| S60 | [antigravity-cli issue 2476](https://github.com/google-antigravity/antigravity-cli/issues/2476) | A user and a collaborator, 2026-12-11 | 2026-12-25, part, api | GitHub terms; facts only | Telemetry switch and flag; open | ours | measured |
| S61 | [Mistral Vibe: ACP agent](https://github.com/mistralai/mistral-vibe/blob/main/vibe/acp/agent.py) | Mistral AI, undated | 2026-12-25, part, api | Apache-2.0 | MCP servers from the client; terminal sign-in | ours | asserted |
| S62 | [Cline: CLI reference](https://github.com/cline/cline/blob/main/docs/cli/cli-reference.mdx) | Cline, undated | 2026-12-25, part, api | Apache-2.0 | Folder variable and flag | ours | rule |
| S63 | [Gemini CLI: ACP mode](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/acp-mode.md) | Google, undated | 2026-12-25, full, api | Apache-2.0 | Start; MCP servers from the client | ours | rule |
| S64 | [Gemini CLI: policy engine](https://github.com/google-gemini/gemini-cli/blob/main/docs/reference/policy-engine.md) | Google, undated | 2026-12-25, full, api | Apache-2.0 | Asking by default; order of policies | ours | rule |
| S65 | [Gemini CLI: configuration](https://github.com/google-gemini/gemini-cli/blob/main/docs/reference/configuration.md) | Google, undated | 2026-12-25, part, api | Apache-2.0 | `GEMINI_CLI_HOME` | ours | rule |
| S66 | [Gemini CLI: terms and privacy](https://github.com/google-gemini/gemini-cli/blob/main/docs/resources/tos-privacy.md) | Google, undated | 2026-12-25, full, api | Apache-2.0 | Third-party use of its sign-in | ours | rule |
| S67 | [Qwen Code: use in an editor](https://github.com/QwenLM/qwen-code/blob/main/docs/users/integration-zed.md) | Qwen, undated | 2026-12-25, full, api | Apache-2.0 | Start over ACP | ours | rule |
| S68 | [Qwen Code: terms and privacy](https://github.com/QwenLM/qwen-code/blob/main/docs/users/support/tos-privacy.md) | Qwen, undated | 2026-12-25, full, api | Apache-2.0 | Terms by kind of sign-in | ours | rule |
| S69 | [Kiro CLI: ACP](https://kiro.dev/docs/cli/acp/) | Amazon, undated | 2026-12-25, part | No open licence seen; ideas only | Start, workspace trust, MCP servers | ours | rule |
| S70 | [Kiro: permissions](https://kiro.dev/docs/permissions/) | Amazon, undated | 2026-12-25, part | No open licence seen; ideas only | Default policy; where rules live | ours | rule |
| S71 | [Kiro: agent settings](https://kiro.dev/docs/custom-agents/configuration-reference/) | Amazon, undated | 2026-12-25, part | No open licence seen; ideas only | No variable for the folder found | ours | rule |
| S72 | [Amp: terms](https://ampcode.com/terms) | Amp, undated | 2026-12-25, part | All rights reserved; ideas only | No clause on other clients found | ours | rule |
| S73 | [ACP registry: Cursor entry](https://github.com/agentclientprotocol/registry/blob/main/cursor/agent.json) | Agent Client Protocol, undated | 2026-12-25, full, api | Apache-2.0; each agent has its own licence | Start command and maker | ours | asserted |
| S74 | [kimi-code issue 4657](https://github.com/MoonshotAI/kimi-code/issues/4657) | A user, 2026-11-03 | 2026-12-25, part, api | GitHub terms; facts only | Subagents refused without asking in the older CLI; open | ours | measured |
| S75 | [copilot-cli issue 5514](https://github.com/github/copilot-cli/issues/5514) | A user, 2026-11-18 | 2026-12-25, part, api | GitHub terms; facts only | An error answer counts as a refusal; open | ours | asserted |
| S76 | [opencode issue 69660](https://github.com/anomalyco/opencode/issues/69660) | A user, 2026-12-10 | 2026-12-25, part, api | GitHub terms; facts only | A remaining case of dropped requests; closed the same day | ours | asserted |
| S77 | [opencode issue 67588](https://github.com/anomalyco/opencode/issues/67588) | A user, 2026-12-01 | 2026-12-25, part, api | GitHub terms; facts only | Requests from a script look the same; open | ours | asserted |
| S78 | [kimi-code issue 4944](https://github.com/MoonshotAI/kimi-code/issues/4944) | A user, 2026-11-14 | 2026-12-25, part, api | GitHub terms; facts only | Cancel did not reach a turn it started itself; open | ours | measured |
| S79 | [kimi-code issue 2828](https://github.com/MoonshotAI/kimi-code/issues/2828) | A user, 2026-08-11 | 2026-12-25, part, api | GitHub terms; facts only | The reported mode can differ from the real one; open | ours | asserted |
| S80 | [cline issue 16099](https://github.com/cline/cline/issues/16099) | A user, 2026-12-13 | 2026-12-25, part, api | GitHub terms; facts only | Plan mode chosen over ACP does not hold; open | ours | asserted |
| S81 | [gemini-cli issue 30814](https://github.com/google-gemini/gemini-cli/issues/30814) | A user, 2026-12-14 | 2026-12-25, part, api | GitHub terms; facts only | Loading drops the chosen mode, shown with approval of everything at launch; open | ours | measured |
| S82 | [T3 Code: provider notes](https://github.com/pingdotgg/t3code/blob/main/docs/internals/03_providers.md) | pingdotgg, undated | 2026-12-25, part, api | MIT | Declared capabilities, no names, recordings | ours | asserted |
| S83 | [T3 Code: ACP providers](https://github.com/pingdotgg/t3code/blob/main/docs/user/providers-acp.md) | pingdotgg, undated | 2026-12-25, part, api | MIT | Any agent from the registry | ours | asserted |
| S84 | [Vibe Kanban: agent trait](https://github.com/BloopAI/vibe-kanban/blob/main/crates/executors/src/executors/mod.rs) | BloopAI, undated | 2026-12-25, part, api | Apache-2.0 | One trait, capabilities, approvals passed in | ours | asserted |
| S85 | [Vibe Kanban: Copilot](https://github.com/BloopAI/vibe-kanban/blob/main/crates/executors/src/executors/copilot.rs) | BloopAI, undated | 2026-12-25, part, api | Apache-2.0 | Allow-all set through the session option | ours | asserted |
| S86 | [acpx: conformance suite](https://github.com/openclaw/acpx/blob/main/conformance/README.md) | openclaw, undated | 2026-12-25, part, api | MIT | Draft cases for ACP adapters | ours | asserted |
| S87 | [acpx: permissions](https://github.com/openclaw/acpx/blob/main/docs/permissions.md) | openclaw, undated | 2026-12-25, part, api | MIT | Unknown options cancel; late answers do not approve | ours | asserted |
| S88 | [CodeCompanion: ACP adapters](https://github.com/olimorris/codecompanion.nvim/tree/main/lua/codecompanion/adapters/acp) | CodeCompanion project, undated | 2026-12-25, part, api | Apache-2.0 | One file per agent; the list only | ours | asserted |
| S89 | [goose issue 14227](https://github.com/aaif-goose/goose/issues/14227) | A user, 2026-12-13 | 2026-12-25, part, api | GitHub terms; facts only | A hosted agent started with everything approved; closed | ours | asserted |
| S90 | [AI coding agent adoption 2026](https://blog.jetbrains.com/research/2026/08/ai-coding-agent-adoption-2026/) | JetBrains, 2026-08 | 2026-12-25, refused | The site refused the request | nothing | none | none |
