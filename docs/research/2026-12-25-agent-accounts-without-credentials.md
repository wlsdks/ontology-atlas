---
title: Letting people use several accounts of their own coding agents without holding a credential
doc_type: research
status: current
area: agents
date: 2026-12-25
---

# Letting people use several accounts of their own coding agents without holding a credential

**Question.** How should a local desktop app that opens the person's own Claude
Code, Codex and other terminal agents let them connect and switch accounts and
set how each agent starts, without ever holding their credentials and without a
licence or terms problem?

**Answer.** Let an account be a name plus a folder, never a credential. The app
starts the person's own installed, unmodified tool in a terminal with that
tool's own folder variable (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`), and the person
signs in there with the tool's own login command (S2, S8, S19, S21). Where a
tool switches accounts itself (Copilot CLI, OpenCode), the app leaves switching
to it (S34, S36). A session keeps the account it started with for life, and a
new default reaches new sessions only. The app must not offer a Claude or
ChatGPT login of its own, touch a token or a keychain entry, call a provider
with the person's login, or move to another account when a limit is reached.

"Documented" below means the maker's own documentation says it. "Observed" means
it was seen in source code or reported by users, and may change without notice.
Nothing here is legal advice.

## 1. What the terms allow

**Anthropic, the terminal route.**

- The Claude Code legal page forbids third-party developers to offer Claude.ai
  login in their own applications or to route requests through plan credentials
  for their users. It adds that "developers may not collect, store, or
  intermediate Claude.ai credentials or session tokens" (S1).
- The same page says these rules do not stop an end user signing in to the
  unmodified Claude Code binary with their own subscription (S1). The
  recommended way stands on this sentence.
- Running Claude Code "in your products or services" requires agreeing to the
  Commercial Terms. The binary stays as published, no built-in sign-in method is
  removed or restricted, each user signs in as themselves, and nobody resells or
  passes on usage (S1). The examples given are hosted sandboxes and other agent
  infrastructure. Whether a local app that opens a copy the person installed is
  covered is not said.
- Plain text may say that a product runs Claude Code. Anthropic's names and
  logos may not be part of a product or feature name or suggest endorsement
  (S1).
- Plans are for ordinary use of Anthropic's own applications, Claude Code
  included. Tools that misstate their identity or route third-party traffic
  against plan limits are prohibited (S4).

**Anthropic, the ACP route.** Atlas's Claude adapter is built on the Agent SDK
(S16), and there the sources disagree.

- The SDK page says "Anthropic does not allow third party developers to offer
  claude.ai login or rate limits for their products" without earlier approval.
  It does not permit the label "Claude Code"; it names "Claude Agent", "Claude"
  inside an Agents menu, and "Powered by Claude" after a name of one's own (S3).
- A help article says that SDK, `claude -p` and third-party app usage still
  draws from the person's plan limits, and that a change announced for June 2026
  is paused (S5). It describes billing and grants no permission.
- Zed tells its users that ACP keeps working with subscriptions as before (S55).
  A contributor to the adapter reads the same help article as a prohibition
  (S63). The adapter has an option that leaves its subscription sign-in out
  (S68).

**Several accounts of one person.** The authentication page itself describes
staying signed in to a work and a personal account, one folder each (S2). The
consumer terms forbid sharing a login with others and going round protective
measures, and do not mention one person holding two accounts (S6). The usage
policy, in force since 2026-12-08, forbids extra accounts made to avoid
detection and deliberate bypassing of limits set in the products (S7). Our
reading: having two accounts is fine, and moving work to the second because the
first ran out is the risky part.

**OpenAI.** Not settled. The site's terms refuse automated reading, so no agent
opened them (S29). The Codex repository shows the maker building saved ChatGPT
logins into its own server (S24). That suggests two accounts are an accepted
use, but source code is not a term. A person must read the terms before the app
offers several ChatGPT accounts.

**Google.** The Gemini CLI terms page calls it a violation for third-party
software to reach the services directly with Gemini CLI's sign-in, and says an
account may be suspended for it (S32). Starting the tool itself is a different
act.

## 2. Official means, tool by tool

| Tool | Separate accounts | Sign in, out | Status | What wins over the saved login |
|---|---|---|---|---|
| Claude Code | `CLAUDE_CONFIG_DIR`, one folder each; documented (S2, S9) | `claude auth login`, `claude auth logout` (S8) | `claude auth status`: JSON, exit 0 or 1 (S8) | Bedrock, Vertex or Foundry switches, then `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_API_KEY`, `apiKeyHelper`, `CLAUDE_CODE_OAUTH_TOKEN`, a named profile (S2) |
| Codex | `CODEX_HOME`, one folder each; observed (S19, S20) | `codex login`, `--device-auth` (S21) | `codex login status`: text on stderr, exit 0 or 1, no JSON (S21) | `CODEX_ACCESS_TOKEN`; `CODEX_API_KEY` only for `codex exec` (S22, S23) |
| Gemini CLI | `GEMINI_CLI_HOME` moves the settings root; documented (S33) | Inside `gemini` (S30) | None found | `GEMINI_API_KEY` can also come from a project's `.env` (S30) |
| Copilot CLI | Built in: `/user list`, `/user switch` (S34); `COPILOT_HOME` exists (S35) | `copilot login` (S34) | None found | `COPILOT_GITHUB_TOKEN`, `GH_TOKEN`, `GITHUB_TOKEN` (S34) |
| OpenCode | Built in: `opencode auth switch` (S36) | `opencode auth login`, `logout` (S36) | `opencode auth list` (S36) | Nothing: a saved account beats an environment key (S36) |
| Cursor CLI | None confirmed | Unconfirmed: login and logout commands, `CURSOR_API_KEY` (S37) | Unconfirmed: a status command (S37) | Unconfirmed |

**Claude Code.**

- A new folder starts empty. Settings, skills, agents, commands, plugins,
  transcripts and automatic memory all live in it, and `.claude.json`, with
  personal MCP servers and project trust, moves too (S10). Since 2.1.347 the
  person's instructions in `~/.claude` no longer load when the variable is set;
  the new folder's `CLAUDE.md` has to import them (S12).
- On macOS the login is in the Keychain, and the entry is keyed to the folder
  (S2). Observed: the entry's name ends in a short hash of the path text
  (S15, S45). Another spelling of the same folder is therefore another, empty
  login. The tool does not expand `~` in the value (S12, S15).
- Folders do not keep two Console sign-ins made without an API key apart, and
  making one signs the person out of claude.ai logins on the machine (S2).
- The status JSON names the sign-in method and, in newer versions, the folder
  and the date the login ends (S8).
- `claude setup-token` prints a token valid for a year and saves it nowhere
  (S2). Whoever uses it must keep it, so the app should not offer it.
- Bedrock and Vertex are chosen by environment variables, not by a login (S2).
- Start options include `--permission-mode`, `--model`, `--settings` and
  `--resume` (S8).

**Codex.**

- The login is by default a file in the home folder. `cli_auth_credentials_store`
  can choose the keyring instead (S70), with an entry keyed to the resolved
  folder path (S20).
- `codex login` first signs out of, and revokes, the login already in that home
  (S21). A second account in the same home destroys the first.
- Accounts inside Codex are a request with 157 reactions, still open (S19). An
  experimental server interface can save at most two ChatGPT logins, but
  switches only between workspaces of the active one (S24). Not ready to build
  on.
- Since 0.157 the terminal client uses a background server, one per home, which
  keeps the environment of the terminal that started it (S25, S26, S27).
  `codex --no-daemon` avoids it (S27).

**Gemini CLI.** Free and personal Google plans moved to Antigravity CLI (`agy`)
on 2026-06-18, so Gemini CLI now serves API keys and organisations (S31). Orca's
documentation says `agy` keeps one login per machine, so two of its accounts
cannot run side by side (S43).

**Usage without a token.** Claude Code hands its status line the five-hour and
seven-day percentages and reset times, for plan logins only and only after a
session's first answer, and only for Pro, Max and Ultra plans (S11). Codex's own server answers a rate-limit request
(S24).

## 3. How other apps do it

| | Orca | Herdr | T3 Code | Zed |
|---|---|---|---|---|
| Agents known | About 45 (S40) | 23, by process and screen (S53) | Not counted | A registry plus custom ones (S66) |
| Start settings | On or off, default agent, command, arguments, environment, permission mode (S42) | Kind and arguments per start, environment per pane (S54) | Folder, environment, arguments per instance (S61) | Command, arguments, environment (S66) |
| Permission default | Bypass flags on for new launches; can be set to manual (S40) | No setting found (S53) | Not read | Not read |
| Several accounts | One folder each for Claude and Codex, shared settings linked or copied in (S39, S44) | None (S56, S58) | An account is a provider instance with its own folder (S61, S62) | Left to the tool (S66, S67) |
| Credentials | Reads, deletes and snapshots keychain entries (S45) | No handling found | Runs the tool's own sign-in (S61) | Says the tool owns them (S67) |
| Usage limits | Calls Anthropic's usage address with the login, on by default; status line if off (S41) | None found (S56) | Asks before reading a sign-in (S64) | Not read |
| Running sessions on a switch | Terminals keep the account until restarted; chats move (S39) | Does not apply | A thread moves only between instances sharing a folder (S61) | Does not apply |
| At a limit | Can switch by itself, opt-in (S39, S42) | None found (S56) | Shows the window and reset time (S61) | Not read |
| Licence | MIT (S38), with LGPL-3.0 image parts bundled (S52) | Apache-2.0; older releases AGPL-3.0 (S60) | MIT (S61) | No single licence; ideas only (S66) |

T3 Code is the closest model for accounts, Zed for the boundary. T3 Code's
contributor notes add two rules worth having: drop credentials from the
environment that the chosen account did not set, and never let a status check
start a login (S69). Orca shows what people ask for, and what goes wrong once an
app handles logins itself.

**What people complain about.**

- Orca: remember an account per project, because forgetting to switch bills the
  wrong one and nothing shows it (66 reactions, S46). Per-repository and
  per-worktree accounts follow with 42 and 37; for those two only the titles were
  read (S47, S48).
- Orca: changing the default moved live chats to another account. People asked
  for an account bound to the session for life; after a move, the new account has
  to read the whole conversation again (S49).
- Orca: a login made elsewhere was read back into a managed account, which then
  used the wrong subscription (S50).
- Orca: 16 reactions ask for automatic failover at a limit (S51). The wish is
  real; section 1 is why not to grant it.
- Herdr: the environment given at start was lost on restore, so a session resumed
  in the wrong profile and was not found (S57). Another person asked to see which
  profile a pane runs under (S58). A Claude session resumed under another account
  goes on under a new session id (S59).

## 4. Known failures

1. **Two processes renewing one login.** Users report that Claude Code's
   renewal token works once, and that several processes racing for it leave an
   empty login (S13, S14). Reports include many worktree terminals on one login
   and a usage meter that renewed the token itself (S13). No reply from Anthropic
   was found in the open thread, and the older one, with 44 reactions, was closed
   without an explanation (S13, S14). A T3 Code user had five such losses in
   twelve days; concurrent checks after an update were suspected, not proven
   (S65).
2. **Short commands stopped halfway.** The changelog lists several fixed
   sign-outs, one from `claude auth status` ending during a renewal and one from
   a program stopping Claude Code right after its first answer (S12). A status
   check is not free of side effects.
3. **Environment keys win.** Interactive Claude Code asks once about
   `ANTHROPIC_API_KEY` and remembers the answer; with `-p` the key is always
   used (S2). Copilot's own documentation warns that a token variable silently
   overrides the saved login (S34).
4. **Wrong browser account.** One person with several Claude accounts pastes the
   link into a private window each time (S18). One Codex report on Windows ties
   repeated sign-outs to two ChatGPT accounts open in the same browser (S28).
   Claude Code copies its login link with `c` (S2) and Codex prints its own
   (S21). Orca can hand over the link instead of opening the browser (S42).
5. **Keychain questions.** One user's test shows a renewal dropping the
   permission given to other readers, so the question returns; several processes
   raised about ten dialogs at once (S17). Orca carries code for that approval,
   because it reads the entry (S71).
6. **Shared Codex server.** Hooks and tools of a later terminal see the first
   terminal's environment (S26, S27). An OpenAI contributor answered that hooks
   belong to the server and not to a terminal (S26).

## 5. What this means for Atlas

**Build.**

1. A list of accounts per tool: a label and one absolute folder path, stored in
   one fixed spelling. For the existing default account set no variable at all,
   since naming the default folder selects a different, empty login. Users report
   this for a sibling variable (S15); we saw it for `CLAUDE_CONFIG_DIR` on 2.1.358
   with a throwaway home and a stand-in keychain program.
2. "Add account" opens a visible terminal in that folder and runs the tool's own
   login. The person can copy the link the tool prints into the right browser
   profile.
3. An account per project, with a default for new sessions. The session keeps
   it, stores the label and folder, and resumes with them. If the folder is gone
   or signed out, ask; never fall back to another account (S46, S57).
4. The account's label on every terminal and session.
5. A warning when a variable from the last column in section 2 is set. Look at
   the name only, never the value. The person's shell start files run after the
   app sets its environment and may change it, so the comparison belongs inside
   the terminal's shell. This point is our inference and needs a test.
6. Status only when asked or after a login, one at a time, and never stopped
   halfway (S12).
7. Start settings per agent: on or off, command path, arguments, environment,
   permission mode, and a default agent. Manual permission is the default,
   because a worktree is not a sandbox (S40).
8. Codex accounts in separate homes, which also separates their background
   servers (S25), and `--no-daemon` where each terminal needs its own
   environment (S27).
9. Before adding a folder, say what does not come along: instructions, skills,
   MCP servers, history (S10, S12). Atlas must also look for transcripts in each
   account's folder, since they are stored there (S10).
10. Usage only from the tool itself (S11, S24).
11. For ACP, no subscription sign-in offered by the app until Anthropic has
    answered; the adapter's own option can leave it out (S68).

**Do not build.**

- A Claude or ChatGPT sign-in screen inside the app.
- Reading, copying, renewing, storing or deleting tokens, login files or
  keychain entries; keeping a `setup-token`.
- Calls to a provider's usage address with the person's login.
- Automatic switching, rotation or pooling of accounts at a limit, or advice to
  do so.
- One account shared between people.
- A changed tool, or one with a sign-in method hidden.
- Vendor names or logos in a feature's name.

**Largest risks.**

1. The terms: whether a local app counts as running Claude Code in a product,
   whether ACP may use a plan login, and OpenAI's unread terms.
2. Lost logins from the tools' own races, more likely when one app opens many
   terminals on one login.
3. The wrong account used without a sign, through an environment key, a path
   spelling, the shared Codex server or a resume.

## What stays unconfirmed

- Whether opening the person's own Claude Code in a local app needs the
  Commercial Terms, and whether the ACP adapter may use a plan login. A written
  answer from Anthropic settles both.
- OpenAI's rules on several accounts and third-party apps. A person reads the
  terms (S29).
- Every Cursor CLI statement; its site allows no automated reading (S37).
- The hash in the keychain entry's name is not in Anthropic's documentation. It
  rests on one app's code and user reports (S15, S45).
- `CODEX_HOME` as the way to keep accounts apart rests on source code and
  issues; OpenAI's own documentation pages were not opened.
- Whether separate folders end the renewal race. One reporter saw no crossover in
  four concurrent processes, while others report losses with separate folders too
  (S13, S65). Sessions sharing one account can still race.
- Anthropic's consumer terms and usage policy were served in Korean, so no
  English wording is quoted (S6, S7).

## Sources

Files in repositories were read on their main branch (Herdr: `master`, OpenCode:
`dev`) and carry no date of their own.

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance) | Anthropic, undated | 2026-12-25, full | All rights reserved; ideas and a short quote only | What third-party developers may not do; conditions for running Claude Code in a product | quoted | rule |
| S2 | [Authentication](https://code.claude.com/docs/en/authentication) | Anthropic, undated | 2026-12-25, full | All rights reserved; ideas only | One folder per account; keychain keyed to the folder; order of credentials | ours | rule |
| S3 | [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview) | Anthropic, undated | 2026-12-25, full | All rights reserved; ideas and a short quote only | No claude.ai login for SDK products without approval; naming | quoted | rule |
| S4 | [Logging in to your Claude account](https://support.claude.com/en/articles/13189465-logging-in-to-your-claude-account) | Anthropic, undated | 2026-12-25, part | All rights reserved; ideas only | What plans are for; prohibited third-party tools | ours | rule |
| S5 | [Use the Claude Agent SDK with your Claude plan](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan) | Anthropic, 2026-10-30 | 2026-12-25, part | All rights reserved; ideas only | The June change is paused; usage draws from plan limits | ours | rule |
| S6 | [Consumer Terms](https://www.anthropic.com/legal/consumer-terms) | Anthropic, 2025-10-08 | 2026-12-25, part | All rights reserved; ideas only | No sharing of a login; nothing on one person with two accounts | ours | rule |
| S7 | [Usage Policy](https://www.anthropic.com/legal/aup) | Anthropic, 2026-12-08 | 2026-12-25, part | All rights reserved; ideas only | No extra accounts to avoid detection; no bypassing of set limits | ours | rule |
| S8 | [CLI reference](https://code.claude.com/docs/en/cli-reference) | Anthropic, undated | 2026-12-25, part | All rights reserved; ideas only | Login, logout and status commands; exit codes; start options | ours | rule |
| S9 | [Environment variables](https://code.claude.com/docs/en/env-vars) | Anthropic, undated | 2026-12-25, part | All rights reserved; ideas only | `CLAUDE_CONFIG_DIR` serves accounts side by side | ours | rule |
| S10 | [The .claude directory](https://code.claude.com/docs/en/claude-directory) | Anthropic, undated | 2026-12-25, full | All rights reserved; ideas only | What lives in the folder and moves with it | ours | rule |
| S11 | [Status line](https://code.claude.com/docs/en/statusline) | Anthropic, undated | 2026-12-25, part | All rights reserved; ideas only | Limit percentages and reset times without a token | ours | rule |
| S12 | [Claude Code changelog](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md) | Anthropic, undated | 2026-12-25, part, api | All rights reserved; ideas only | Instructions not loaded; `~` not expanded; fixed sign-outs | ours | asserted |
| S13 | [claude-code issue 88583](https://github.com/anthropics/claude-code/issues/88583) | Users, 2026-08-21 | 2026-12-25, full, api | GitHub terms; facts only | Renewal race empties the login | ours | asserted |
| S14 | [claude-code issue 24317](https://github.com/anthropics/claude-code/issues/24317) | Users, undated | 2026-12-25, part, api | GitHub terms; facts only | The same race, closed on 2026-05-07 without explanation | ours | asserted |
| S15 | [claude-code issue 79223](https://github.com/anthropics/claude-code/issues/79223) | Users, 2026-07-19 | 2026-12-25, part, api | GitHub terms; facts only | The path text decides which login is read | ours | asserted |
| S16 | [Claude ACP adapter README](https://github.com/agentclientprotocol/claude-agent-acp/blob/main/README.md) | Agent Client Protocol, undated | 2026-12-25, part, api | Apache-2.0 | The adapter is built on the Agent SDK | ours | asserted |
| S17 | [claude-code issue 94491](https://github.com/anthropics/claude-code/issues/94491) | A user, 2026-09-15 | 2026-12-25, part, api | GitHub terms; facts only | A renewal drops the keychain permission | ours | measured |
| S18 | [claude-code issue 105301](https://github.com/anthropics/claude-code/issues/105301) | A user, 2026-10-26 | 2026-12-25, part, api | GitHub terms; facts only | Private window needed with several accounts | ours | asserted |
| S19 | [codex issue 4432](https://github.com/openai/codex/issues/4432) | Users, 2025-09-29 | 2026-12-25, full, api | GitHub terms; facts only | Accounts are requested, not shipped; one home each | ours | asserted |
| S20 | [codex login storage](https://github.com/openai/codex/blob/main/codex-rs/login/src/auth/storage.rs) | OpenAI, undated | 2026-12-25, part, api | Apache-2.0 | Keyring key made from the resolved path | ours | asserted |
| S21 | [codex login command](https://github.com/openai/codex/blob/main/codex-rs/cli/src/login.rs) | OpenAI, undated | 2026-12-25, part, api | Apache-2.0 | A login revokes the earlier one; status output | ours | asserted |
| S22 | [codex login manager](https://github.com/openai/codex/blob/main/codex-rs/login/src/auth/manager.rs) | OpenAI, undated | 2026-12-25, part, api | Apache-2.0 | Order of the credentials | ours | asserted |
| S23 | [codex terminal client](https://github.com/openai/codex/blob/main/codex-rs/tui/src/lib.rs) | OpenAI, undated | 2026-12-25, part, api | Apache-2.0 | Interactive use ignores `CODEX_API_KEY` | ours | asserted |
| S24 | [codex app-server README](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md) | OpenAI, undated | 2026-12-25, part, api | Apache-2.0 | Experimental saved logins; rate-limit request | ours | rule |
| S25 | [codex app-server daemon README](https://github.com/openai/codex/blob/main/codex-rs/app-server-daemon/README.md) | OpenAI, undated | 2026-12-25, full, api | Apache-2.0 | One server per home; it keeps its first environment | ours | rule |
| S26 | [codex issue 48500](https://github.com/openai/codex/issues/48500) | Users and an OpenAI contributor, 2026-09-26 | 2026-12-25, part, api | GitHub terms; facts only | Hooks see the first terminal's environment | ours | measured |
| S27 | [herdr issue 4649](https://github.com/herdrdev/herdr/issues/4649) | Users and maintainer, 2026-09-26 | 2026-12-25, full, api | GitHub terms; facts only | The shared server's effect on terminals; `--no-daemon` | ours | asserted |
| S28 | [codex issue 39199](https://github.com/openai/codex/issues/39199) | A user, 2026-08-18 | 2026-12-25, part, api | GitHub terms; facts only | Two web accounts and repeated sign-outs | ours | asserted |
| S29 | [OpenAI terms of use](https://openai.com/policies/row-terms-of-use/) | OpenAI, undated | 2026-12-25, refused | Terms forbid automated reading | nothing | none | none |
| S30 | [Gemini CLI authentication](https://github.com/google-gemini/gemini-cli/blob/main/docs/get-started/authentication.mdx) | Google, undated | 2026-12-25, full, api | Apache-2.0 | Sign-in inside the tool; keys from `.env` | ours | rule |
| S31 | [Gemini CLI README](https://github.com/google-gemini/gemini-cli/blob/main/README.md) | Google, undated | 2026-12-25, part, api | Apache-2.0 | Personal plans moved to Antigravity CLI | ours | asserted |
| S32 | [Gemini CLI terms and privacy](https://github.com/google-gemini/gemini-cli/blob/main/docs/resources/tos-privacy.md) | Google, undated | 2026-12-25, part, api | Apache-2.0 | Third-party use of its sign-in is a violation | ours | rule |
| S33 | [Gemini CLI configuration](https://github.com/google-gemini/gemini-cli/blob/main/docs/reference/configuration.md) | Google, undated | 2026-12-25, part, api | Apache-2.0 | `GEMINI_CLI_HOME` | ours | rule |
| S34 | [Authenticating Copilot CLI](https://github.com/github/docs/blob/main/content/copilot/how-tos/copilot-cli/set-up-copilot-cli/authenticate-copilot-cli.md) | GitHub, undated | 2026-12-25, full, api | CC-BY-4.0 | Built-in accounts; token variables override | ours | rule |
| S35 | [Copilot CLI command reference](https://github.com/github/docs/blob/main/content/copilot/reference/copilot-cli-reference/cli-command-reference.md) | GitHub, undated | 2026-12-25, part, api | CC-BY-4.0 | `COPILOT_HOME` | ours | rule |
| S36 | [OpenCode CLI providers](https://github.com/anomalyco/opencode/blob/dev/services/site/src/docs/content/cli/providers.mdx) | OpenCode, undated | 2026-12-25, full, api | MIT | Built-in accounts and switching | ours | rule |
| S37 | [Cursor](https://cursor.com/terms-of-service) | Cursor, undated | 2026-12-25, search result | Terms forbid automated reading; pages not opened | Unconfirmed command names | ours | asserted |
| S38 | [Orca licence](https://github.com/stablyai/orca/blob/main/LICENSE) | stablyai, undated | 2026-12-25, part, api | MIT | The licence | ours | rule |
| S39 | [Orca: Codex accounts](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/agents/codex-hot-swap.mdx) | stablyai, undated | 2026-12-25, full, api | MIT | One home each; what a switch reaches | ours | asserted |
| S40 | [Orca: supported agents](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/agents/supported.mdx) | stablyai, undated | 2026-12-25, full, api | MIT | Agents, launch flags, a worktree is no sandbox | ours | asserted |
| S41 | [Orca: usage tracking](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/agents/usage-tracking.mdx) | stablyai, undated | 2026-12-25, full, api | MIT | Where its usage numbers come from | ours | asserted |
| S42 | [Orca: settings](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/settings.mdx) | stablyai, undated | 2026-12-25, part, api | MIT | Start settings; copy the sign-in link | ours | asserted |
| S43 | [Orca: Antigravity accounts](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/agents/antigravity-accounts.mdx) | stablyai, undated | 2026-12-25, full, api | MIT | `agy` has one login per machine | ours | asserted |
| S44 | [Orca: shared Claude settings](https://github.com/stablyai/orca/blob/main/src/main/claude-accounts/profiles/setup/claude-profile-sharing.ts) | stablyai, undated | 2026-12-25, full, api | MIT | Which settings are shared and which never | ours | asserted |
| S45 | [Orca: keychain access](https://github.com/stablyai/orca/blob/main/src/main/claude-accounts/runtime-auth/keychain.ts) | stablyai, undated | 2026-12-25, part, api | MIT | The entry's name; Orca reads and deletes entries | ours | asserted |
| S46 | [orca issue 23227](https://github.com/stablyai/orca/issues/23227) | Users, 2026-09-26 | 2026-12-25, full, api | GitHub terms; facts only | An account per project, no silent fallback | ours | asserted |
| S47 | [orca issue 47020](https://github.com/stablyai/orca/issues/47020) | Users, 2026-11-22 | 2026-12-25, part, api | GitHub terms; facts only | An account per repository (title only) | ours | asserted |
| S48 | [orca issue 9496](https://github.com/stablyai/orca/issues/9496) | Users, 2026-07-20 | 2026-12-25, part, api | GitHub terms; facts only | An account per worktree (title only) | ours | asserted |
| S49 | [orca issue 48321](https://github.com/stablyai/orca/issues/48321) | Users, 2026-11-24 | 2026-12-25, full, api | GitHub terms; facts only | A switch moved live chats | ours | asserted |
| S50 | [orca issue 28287](https://github.com/stablyai/orca/issues/28287) | A user, 2026-10-13 | 2026-12-25, full, api | GitHub terms; facts only | A managed account was overwritten | ours | asserted |
| S51 | [orca issue 20512](https://github.com/stablyai/orca/issues/20512) | Users, 2026-09-13 | 2026-12-25, full, api | GitHub terms; facts only | The wish for failover at a limit | ours | asserted |
| S52 | [Orca: image library notice](https://github.com/stablyai/orca/blob/main/resources/licenses/heic-to/README.md) | stablyai, undated | 2026-12-25, full, api | MIT repository; the parts are LGPL-3.0 | Parts under another licence | ours | rule |
| S53 | [Herdr: agents](https://github.com/herdrdev/herdr/blob/master/docs/next/website/src/content/docs/agents.mdx) | herdrdev, undated | 2026-12-25, full, api | Apache-2.0 | 23 agents, found by process and screen | ours | asserted |
| S54 | [Herdr: CLI reference](https://github.com/herdrdev/herdr/blob/master/docs/next/website/src/content/docs/cli-reference.mdx) | herdrdev, undated | 2026-12-25, part, api | Apache-2.0 | Start by kind and arguments; environment per pane | ours | asserted |
| S55 | [What Anthropic's new Claude billing means for Zed users](https://zed.dev/blog/anthropic-subscription-changes) | Zed Industries, 2026-05-14 | 2026-12-25, part | No licence seen; ideas only | Updated 2026-06-16: ACP works with plans as before | ours | asserted |
| S56 | [Herdr: configuration](https://github.com/herdrdev/herdr/blob/master/docs/next/website/src/content/docs/configuration.mdx) | herdrdev, undated | 2026-12-25, part, api | Apache-2.0 | No accounts, limits or default agent found | ours | asserted |
| S57 | [herdr issue 1269](https://github.com/herdrdev/herdr/issues/1269) | A user, 2026-07-10 | 2026-12-25, full, api | GitHub terms; facts only | Environment lost on restore | ours | asserted |
| S58 | [herdr issue 5378](https://github.com/herdrdev/herdr/issues/5378) | A user and maintainer, undated | 2026-12-25, full, api | GitHub terms; facts only | The profile is not shown; closed 2026-10-18 | ours | asserted |
| S59 | [herdr issue 6477](https://github.com/herdrdev/herdr/issues/6477) | A user, 2026-12-17 | 2026-12-25, full, api | GitHub terms; facts only | Resume under another account changes the id | ours | asserted |
| S60 | [herdr issue 1340](https://github.com/herdrdev/herdr/issues/1340) | The maintainer, 2026-07-11 | 2026-12-25, part, api | GitHub terms; facts only | From AGPL-3.0 to Apache-2.0; older releases stay | ours | asserted |
| S61 | [T3 Code: Claude](https://github.com/pingdotgg/t3code/blob/main/docs/user/providers-claude.md) | pingdotgg, undated | 2026-12-25, full, api | MIT | An account is an instance with its own folder | ours | asserted |
| S62 | [T3 Code: Codex](https://github.com/pingdotgg/t3code/blob/main/docs/user/providers-codex.md) | pingdotgg, undated | 2026-12-25, full, api | MIT | One home per account | ours | asserted |
| S63 | [claude-agent-acp issue 782](https://github.com/agentclientprotocol/claude-agent-acp/issues/782) | Users and a contributor, 2026-06-17 | 2026-12-25, full, api | GitHub terms; facts only | The help article read as a prohibition | ours | asserted |
| S64 | [T3 Code: usage](https://github.com/pingdotgg/t3code/blob/main/docs/user/usage.md) | pingdotgg, undated | 2026-12-25, full, api | MIT | Permission before reading a sign-in | ours | asserted |
| S65 | [t3code issue 6022](https://github.com/pingdotgg/t3code/issues/6022) | A user, 2026-08-10 | 2026-12-25, part, api | GitHub terms; facts only | Five lost logins in twelve days, separate folders | ours | asserted |
| S66 | [Zed: external agents](https://github.com/zed-industries/zed/blob/main/docs/src/ai/external-agents.md) | Zed Industries, undated | 2026-12-25, full, api | No single licence detected; ideas only | The agent owns its login and billing | ours | asserted |
| S67 | [Zed: terminal threads](https://github.com/zed-industries/zed/blob/main/docs/src/ai/terminal-threads.md) | Zed Industries, undated | 2026-12-25, full, api | No single licence detected; ideas only | The tool in the terminal owns the login | ours | asserted |
| S68 | [Claude ACP adapter: sign-in methods](https://github.com/agentclientprotocol/claude-agent-acp/blob/main/src/auth-methods.ts) | Agent Client Protocol, undated | 2026-12-25, full, api | Apache-2.0 | Subscription sign-in can be left out | ours | asserted |
| S69 | [T3 Code: provider notes](https://github.com/pingdotgg/t3code/blob/main/docs/internals/03_providers.md) | pingdotgg, undated | 2026-12-25, part, api | MIT | Drop credentials the account did not set; checks start no login | ours | asserted |
| S70 | [codex settings schema](https://github.com/openai/codex/blob/main/codex-rs/core/config.schema.json) | OpenAI, undated | 2026-12-25, part, api | Apache-2.0 | File by default, keyring by choice | ours | rule |
| S71 | [Orca: keychain approval](https://github.com/stablyai/orca/blob/main/src/main/claude-accounts/runtime-auth/keychain-approval-reads.ts) | stablyai, undated | 2026-12-25, part, api | MIT | Reading the entry can raise a question | ours | asserted |
