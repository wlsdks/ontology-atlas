---
title: How coding agents tell another program how much of the plan is used
doc_type: research
status: current
area: agents
date: 2026-12-28
---

# How coding agents tell another program how much of the plan is used

**Question.** For eleven coding agents: is there an official or readable way for
a local desktop app to learn how much of the person's plan is used and when it
resets, without touching a sign-in token or credential file and without scraping
a website? Claude Code is left out, because its status line already does this.

**Answer.** Codex can be built now: its own app server answers with percent,
window length and reset time (S1, S2). Four more have a way with a catch:
opencode (S11, S12), Copilot CLI (S15), Grok Build (S20) and Kiro CLI (S32).
Gemini CLI hands nothing out (S6, S7), but personal Google plans have moved to
Antigravity CLI (S5), which prints its quota as JSON (S8).

We ran Codex 0.180.0 alone, signed in, signed out and with no network (section 2);
none of the others. "Read in source" means the code says so,
"documented" means the maker's page says so. Nothing here is legal advice.

## 1. Ranked

| Agent | Best way | Figures | Cost and freshness | Stability | Terms seen | Confidence |
|---|---|---|---|---|---|---|
| Codex CLI | `codex app-server`, then `account/rateLimits/read` | Used percent, window in minutes, reset time, credits, per limit (S1, S2) | Codex asks its backend on each call; no model turn (S2) | Method is in the stable set (S2); the command is labelled experimental (S3) | Apache-2.0. A client should name itself (S1). OpenAI's terms not read | Ran; read in source |
| Antigravity CLI (after Gemini CLI) | `agy usage --json`; or its status line command | Left per limit, reset time (S8, S9); plan tier in the status line (S9) | Asks the backend (S8); cost in quota not stated | Not marked experimental; since 1.5.22 (S10) | Unmodified use through supported interfaces is allowed; its credentials elsewhere are not (S14) | Documented; field names of the JSON not documented |
| opencode | `opencode api GET /api/experimental/usage/limits` | OpenCode Go only: percent, limited or not, reset for 5 hours, week, month (in the schema beside S11, checked once); budgets in dollars (S11) | The server asks the Console on each call; no turn (S12) | Marked experimental (S11) | MIT | Read in source |
| Copilot CLI | `account.getQuota` over JSON-RPC, through the SDK or `copilot --server --stdio` | Percent left, window, reset when known (S15) | No session needed; can answer from cache (S15) | Marked experimental (S15); the server options are hidden (S17) | SDK MIT; the CLI has its own licence (S18) | Documented; reset time reported wrong (S16) |
| Grok Build | `_x.ai/billing` over `grok agent stdio` | Percent of credits used, start and end of the week or month (S20) | Grok asks its backend; no turn (S20) | Not in its guide's list of methods (S21); source predates the new program | Apache-2.0; service terms not read | Read in old source; today's program unconfirmed |
| Kiro CLI | `kiro-cli chat --no-interactive "/usage" --v2` | Credits used and left (S32); reset only in a third party's sample (S35) | Starts a chat session; turn cost unclear (S35) | Text; no JSON option documented (S32, S45) | AWS Customer Agreement (S34) | Partly documented |
| Amp | `amp usage` | Balance; monthly allowance (S30) | Not stated | Text; no JSON found (S30, S31) | No ban seen in the terms; the use policy was not found (S36) | Documented without format |
| Qwen Code | None found for the percentage | In its own screen: percent left and reset (S24) | At most a minute old, there only (S24) | Not handed out | Apache-2.0 | Read in source: absent |
| Gemini CLI | None | In its own screen only (S6) | Not applicable | Not applicable | Apache-2.0; using its login elsewhere is barred (S6) | Read in source: absent |
| Factory Droid | None | `/limits` on screen: 5 hours, 7 days, 30 days (S27, S44); none found in the protocol (S28) | Not applicable | Not applicable | Bars service to third parties and competing products (S29) | Not found |
| Cursor CLI | None | Not found | Not found | Not found | The site is closed to our agents | Not found; pages not read |
| Goose | None | No plan of its own found; it runs on other providers (S26) | Not applicable | Not applicable | Apache-2.0 | Not found |

## 2. Codex, three ways

1. **Ask.** Start `codex app-server`, do the handshake, call
   `account/rateLimits/read`. Codex uses its own sign-in, and an account that is
   not signed in with ChatGPT gets an error, but for a model provider that names a
   usage address of its own (S2). Input must stay open until the
   answer arrives, or the server ends first (S4). Codex refreshes its own footer
   every 60 seconds, and every 30, 15 and 5 from 75, 90 and 99 % (S37); we would not go faster than 60.
   Leave out the field for Luna Reserve, which lets the backend record that the
   person was part of an experiment, and never call the neighbouring method that
   spends an earned reset (S2). Our run on 28 December, on a free plan: an answer
   after 0.8 s with `usedPercent`, `windowDurationMins` (43,200, so 30 days) and
   `resetsAt` for one limit and none for the second; error -32600 signed out and
   -32603 with no network.
2. **Be told.** Since 0.178.0 a local MCP server can draw Codex's footer without
   an experimental switch (S13). Codex hands it the session state, with used
   percent, window and reset time, about once a second (S13). The person must pick
   it in `/statusline`, it replaces the built-in footer, and it works only while
   Codex is open. The state also holds the folder and thread name.
3. **Read the session files.** The event with token counts carries the same
   limits and is written to disk (S19). We found no promise about that format,
   the files hold the conversation, and they may be compressed (S1). Do not build
   on it.

The section that documents the method stands in the README of 0.180.0 and not in
the one on the main branch on 28 December; where it went was not checked (S1).
Two open requests ask OpenAI for a simpler or officially supported way. We saw
no answer from OpenAI in either (S4, S43).

## 3. The catches

- **Gemini CLI.** Since 18 June 2026 it serves only organisations and paid keys
  (S5). The quota that it sends over ACP is token counts of the turn (S7).
- **Antigravity CLI.** A developer asked Google in August whether a desktop app
  may show these figures; the page we read held no answer (S25). The status line
  also carries the person's email address (S9), which Atlas should drop. `agy usage`
  does not work with a Gemini API key (S8).
- **opencode.** Only people on OpenCode Go or with a Console budget get figures;
  others get nothing (S11, S12). The command talks to opencode's own server
  and signs in to it by itself (S38).
- **Copilot CLI.** Its status line command does not carry the quota, says an open
  request (S22). A user of 1.0.80 got the time of asking in place of the reset
  time; that report is open (S16). The SDK now has a separate optional reset field
  (S15), and whether that cures it is unproven.
- **Grok Build.** Its status line guide says a rate-limit summary is not sent (S23).
  The readable source stops on 29 September 2026. On 30 November the maker merged
  Cursor's CLI into it (S39), and its reference now speaks of a legacy CLI (S40).
  A third party reports `grok usage --json` as a second way (S35); the maker's
  reference does not list it (S40), so it is unconfirmed.
- **Kiro CLI.** Version 3 may send the slash command to the model as a prompt, a
  third party reports (S35). Credits reset on the first of the month, UTC (S33).
- **Qwen Code.** Its server lists limit windows seen in failed requests, so they
  appear only once a limit was hit (S41).
- **Cursor CLI.** Its documentation and forum are on a site our list closes to
  agents. Search results showed requests for such a figure and no answer, which is
  unconfirmed.

## 4. What we suggest (our inference)

Build Codex by asking, once a minute at most and only while the figures are
shown. Take opencode next, then Antigravity CLI if Atlas hosts it. Show Copilot's
percentage without a reset time until a recording proves it. Show nothing for the
others, and say so, in place of a guess.

## What stays unconfirmed

- Every line above but Codex's on a real computer. One recording per program settles it: the
  answer, how long it takes, and the quota before and after.
- Whether `agy usage` and `amp usage` cost quota, and the shape of their output.
- Whether today's Grok Build still answers `_x.ai/billing`.
- OpenAI's and SpaceXAI's terms of service. A person reads them. SpaceXAI's change
  log refused our reader (S42).
- Most web pages were read through a fetching tool's summary. The part of Factory's
  protocol page past its first 200,000 characters was not read.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Codex: app server README at 0.180.0](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server/README.md) | OpenAI, 2026-12-23 | 2026-12-28, part, api | Apache-2.0 | The method, its fields, naming the client, compressed files | ours | rule |
| S2 | [Codex: account requests in source](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server/src/request_processors/account_processor.rs) | OpenAI, 2026-12-23 | 2026-12-28, part, api | Apache-2.0 | Backend call, errors, fields; read with the protocol files beside it | ours | asserted |
| S3 | [Codex: command list in source](https://github.com/openai/codex/blob/main/codex-rs/cli/src/main.rs) | OpenAI, undated | 2026-12-28, part, api | Apache-2.0 | The app server command is labelled experimental | ours | asserted |
| S4 | [codex issue 56370](https://github.com/openai/codex/issues/56370) | Users, 2026-10-23 | 2026-12-28, part, api | GitHub terms; facts only | A request for a simple way; input must stay open | ours | measured |
| S5 | [Gemini CLI: README](https://github.com/google-gemini/gemini-cli/blob/main/README.md) | Google, undated | 2026-12-28, part, api | Apache-2.0 | Personal plans moved to Antigravity CLI on 18 June 2026 | ours | rule |
| S6 | [Gemini CLI: configuration in source](https://github.com/google-gemini/gemini-cli/blob/v0.74.1/packages/core/src/config/config.ts) | Google, 2026-12-17 | 2026-12-28, part, api | Apache-2.0 | Quota stays inside the program; read with its stats command and terms page | ours | asserted |
| S7 | [Gemini CLI: ACP session in source](https://github.com/google-gemini/gemini-cli/blob/v0.74.1/packages/cli/src/acp/acpSession.ts) | Google, 2026-12-17 | 2026-12-28, part, api | Apache-2.0 | The quota field over ACP holds token counts | ours | asserted |
| S8 | [Antigravity CLI: usage](https://antigravity.google/docs/cli/commands/usage.md) | Google, undated | 2026-12-28, part | No open licence seen; facts only | The usage command, its rows, JSON option, limits | ours | rule |
| S9 | [Antigravity CLI: status line](https://antigravity.google/docs/cli/statusline.md) | Google, undated | 2026-12-28, part | No open licence seen; facts only | Quota, reset, plan tier and email in the payload | ours | rule |
| S10 | [Antigravity: change log](https://antigravity.google/changelog) | Google, 2026-12-11 | 2026-12-28, part | No open licence seen; facts only | The usage command came with 1.5.22 on 2 December | ours | rule |
| S11 | [opencode: usage route](https://github.com/anomalyco/opencode/blob/v2.6.7/packages/protocol/src/groups/usage.ts) | opencode, 2026-12-22 | 2026-12-28, full, api | MIT | Experimental route and fields; read with its schema | ours | asserted |
| S12 | [opencode: usage limits in source](https://github.com/anomalyco/opencode/blob/v2.6.7/packages/core/src/usage-limits.ts) | opencode, 2026-12-22 | 2026-12-28, full, api | MIT | Two calls to the Console; empty without a workspace | ours | asserted |
| S13 | [Codex: status line guide](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/skills/src/assets/samples/create-statusline/SKILL.md) | OpenAI, 2026-12-10 | 2026-12-28, full, api | Apache-2.0 | An MCP server draws the footer; refresh; payload; read with the 0.178.0 notes | ours | rule |
| S14 | [Antigravity terms](https://antigravity.google/terms) | Google, undated | 2026-12-28, part | Terms; facts only | Supported interfaces are allowed; credentials elsewhere are not | ours | rule |
| S15 | [Copilot SDK: usage and billing](https://github.com/microsoft/copilot-sdk/blob/main/docs/features/usage-and-billing.md) | Microsoft, undated | 2026-12-28, part, api | MIT | The quota call, its fields, cache choice, experimental label | ours | rule |
| S16 | [copilot-cli issue 4504](https://github.com/github/copilot-cli/issues/4504) | A user, undated | 2026-12-28, part, api | GitHub terms; facts only | The raw call works in 1.0.80; the reset time was wrong | ours | measured |
| S17 | [Copilot CLI: change log](https://github.com/github/copilot-cli/blob/main/changelog.md) | GitHub, undated | 2026-12-28, part, api | Own licence; facts only | The server options are hidden | ours | rule |
| S18 | [Copilot CLI: licence](https://github.com/github/copilot-cli/blob/main/LICENSE.md) | GitHub, undated | 2026-12-28, part, api | Own licence; facts only | Running is allowed; no changes to the program | ours | rule |
| S19 | [Codex: what is kept in session files](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/rollout/src/policy.rs) | OpenAI, 2026-12-23 | 2026-12-28, part, api | Apache-2.0 | Token count events, which carry the limits, are kept | ours | asserted |
| S20 | [Grok Build: billing in source](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-shell/src/extensions/billing.rs) | SpaceXAI, 2026-09-29 | 2026-12-28, part, api | Apache-2.0 | The billing method and its fields | ours | asserted |
| S21 | [Grok Build: agent mode](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/15-agent-mode.md) | SpaceXAI, undated | 2026-12-28, part, api | Apache-2.0 | Its method list is not complete and leaves out billing | ours | rule |
| S22 | [copilot-cli issue 5029](https://github.com/github/copilot-cli/issues/5029) | A user, 2026-10-01 | 2026-12-28, full, api | GitHub terms; facts only | The status line has no account quota | ours | asserted |
| S23 | [Grok Build: status line guide](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/25-status-line.md) | SpaceXAI, undated | 2026-12-28, full, api | Apache-2.0 | No rate-limit summary is sent | ours | rule |
| S24 | [Qwen Code: subscription usage design](https://github.com/QwenLM/qwen-code/blob/main/docs/design/subscription-usage.md) | Qwen, undated | 2026-12-28, full, api | Apache-2.0 | Percent left and reset in its own screen; read with the status line page, which lacks them | ours | rule |
| S25 | [Forum question on a desktop app](https://discuss.ai.google.dev/t/is-it-permitted-for-a-third-party-desktop-utility-to-display-quota-data-from-the-antigravity-cli-statusline/178823) | A developer, 2026-08-18 | 2026-12-28, part | No licence seen; facts only | The question stands without an answer | ours | asserted |
| S26 | [Goose: providers in source](https://github.com/aaif-goose/goose/tree/main/crates/goose/src/providers) | Goose authors, 2026-12-25 | 2026-12-28, part, api | Apache-2.0 | Runs on other plans; no plan figure found in the two Codex files | ours | asserted |
| S27 | [Factory: individual plans](https://docs.factory.com/pricing/individuals.md) | Factory, undated | 2026-12-28, part | No open licence seen; facts only | Three rolling windows; shown by a command on screen | ours | rule |
| S28 | [Factory: protocol reference](https://docs.factory.com/droid-exec/stream-jsonrpc-reference.md) | Factory, undated | 2026-12-28, part | No open licence seen; facts only | No plan figure in the part we read | ours | rule |
| S29 | [Factory terms](https://factory.com/legal/terms) | Factory, 2026-11-06 | 2026-12-28, part | Terms; facts only | No service to third parties, no competing product | ours | rule |
| S30 | [Amp: pricing](https://ampcode.com/docs/pricing) | Amp, undated | 2026-12-28, part | No open licence seen; facts only | The usage command; allowance resets monthly | ours | rule |
| S31 | [Amp: CLI page](https://ampcode.com/docs/cli) | Amp, undated | 2026-12-28, part | No open licence seen; facts only | No JSON for usage | ours | rule |
| S32 | [Kiro: slash commands](https://kiro.dev/docs/reference/slash-commands/) | AWS, undated | 2026-12-28, part | AWS content; facts only | The usage command, also without a chat window; no JSON | ours | rule |
| S33 | [Kiro: billing questions](https://kiro.dev/docs/billing/related-questions/) | AWS, undated | 2026-12-28, part | AWS content; facts only | Credits reset at the start of the month | ours | rule |
| S34 | [Kiro: licence](https://kiro.dev/license/) | AWS, undated | 2026-12-28, part | AWS Customer Agreement; facts only | Which agreement applies | ours | rule |
| S35 | [CodexBar: provider notes](https://github.com/steipete/CodexBar/tree/main/docs) | CodexBar author, 2026-12-22 | 2026-12-28, part, api | MIT | Leads for Grok and Kiro from an app that shows these figures | ours | asserted |
| S36 | [Amp terms](https://ampcode.com/terms) | Amp, undated | 2026-12-28, part | Terms; facts only | No ban on such use seen; the use policy page was missing | ours | rule |
| S37 | [Codex: footer refresh in source](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/tui/src/chatwidget/rate_limits.rs) | OpenAI, 2026-12-23 | 2026-12-28, part, api | Apache-2.0 | Every 60 seconds, faster above 75 % | ours | asserted |
| S38 | [opencode: api command in source](https://github.com/anomalyco/opencode/blob/v2.6.7/packages/cli/src/commands/handlers/api.ts) | opencode, 2026-12-22 | 2026-12-28, part, api | MIT | Finds the server and signs in to it by itself | ours | asserted |
| S39 | [Grok: Cursor is now Grok Build](https://grok.com/news/cursor-is-now-grok-build) | SpaceXAI, 2026-11-30 | 2026-12-28, part | No open licence seen; facts only | Cursor's CLI users move to Grok Build | ours | rule |
| S40 | [Grok Build: CLI reference](https://docs.grok.com/build/cli/reference.md) | SpaceXAI, undated | 2026-12-28, part | No open licence seen; facts only | A legacy CLI exists; no usage command listed | ours | rule |
| S41 | [Qwen Code: errors and quota design](https://github.com/QwenLM/qwen-code/blob/main/docs/design/usage-dashboard-errors-and-quota.md) | Qwen, undated | 2026-12-28, part, api | Apache-2.0 | Limit windows are learned from failed requests | ours | rule |
| S42 | [Grok Build: change log](https://x.ai/build/changelog) | SpaceXAI, undated | 2026-12-28, refused | Not read | nothing | none | none |
| S43 | [codex issue 65660](https://github.com/openai/codex/issues/65660) | A user, 2026-12-04 | 2026-12-28, full, api | GitHub terms; facts only | Asks whether a third-party app may do this; no reply | ours | asserted |
| S44 | [Factory: CLI reference](https://docs.factory.com/droid-cli/cli-reference.md) | Factory, undated | 2026-12-28, part | No open licence seen; facts only | The limits command is for the screen | ours | rule |
| S45 | [Kiro: CLI commands](https://kiro.dev/docs/reference/cli-commands/) | AWS, undated | 2026-12-28, part | AWS content; facts only | The version 2 option; no command for credits | ours | rule |
