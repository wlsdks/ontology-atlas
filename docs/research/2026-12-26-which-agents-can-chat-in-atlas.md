---
title: Which of the other thirty agent programs could chat inside Atlas
doc_type: research
status: current
area: agents
date: 2026-12-26
---

# Which of the other thirty agent programs could chat inside Atlas

**Question.** Atlas opens a chat only with a program shown to ask before it
writes. [Yesterday's file](2026-12-25-more-agents-to-host.md) judged twelve
programs of the agent registry. What do the makers' pages and open source say
about the other thirty?

**Answer.** Few can be hosted on their own promise. Three ask as they stand and
are worth recording: GLM Agent, siGit Code and GitLab Duo CLI. Six more could be
made to ask with settings Atlas brings: Grok Build, Devin CLI, Kilo, MiniMax
Code, Kimchi and Autohand Code. The other twenty-one do not qualify today,
Muse Code among them. So Atlas supports many agents sooner by holding the
folder shut itself than by waiting for each program to ask: on macOS that
worked in our trial (section 4).

We ran none of the thirty programs, so no line here opens a chat. "Asks" always
means that the maker's page or source says so.

## 1. Worth recording as they are

| Program | Why | Look at first |
|---|---|---|
| GLM Agent | Its default mode asks for writes, edits and commands (S26) | Calls to a client's MCP tools run unasked in every mode, so Atlas must guard its own (S26) |
| siGit Code | Its default asks for writes, commands and tools it does not know (S27) | The person's settings for one tool beat the general one |
| GitLab Duo CLI | Asks per tool, and has no automatic mode over ACP (S18) | It is an experiment. The page does not say outright that edits ask, or that client MCP servers are used |

## 2. Possible when Atlas brings the rules

| Program | What Atlas would set | What could still undo it |
|---|---|---|
| Grok Build | Its own folder, the asking mode, and `ask` rules, which are read before any `allow` (S9) | Remembered grants, always-approve (S9), and Claude's settings in the home folder, which it also reads (S11) |
| Devin CLI | `ask` rules at the person's level, which a project cannot loosen (S16) | An organisation's rules; saved approvals inside the repository (S16) |
| Kilo | `ask` for edits and commands; edits are allowed by default (S28) | Project settings, agent rules, saved choices |
| MiniMax Code | An `ask` rule for each whole tool, read before its exception for project files (S29) | How to hand it that rule was not found |
| Kimchi | The variable for the asking mode; it starts in an automatic one (S30) | Permission files of a trusted project |
| Autohand Code | The default mode in its own folder (S31) | Project allow lists. One choice labelled as once lasts for the session (S31) |

**Grok Build.** Started with `grok agent stdio`; its guide makes the question
part of ACP (S8). Seen in source: the client's MCP servers are taken,
and a value sent with the session beats the default (S10). A folder
variable moves settings and grants (S12), and a second one can point back
to the usual sign-in (S13). The public source ends at 1.0.45 (S7)
while Atlas's registry starts 1.0.119, so each of these needs a recording. The
maker's service terms refused our reader (S14); a person reads them.

**Devin CLI.** `devin acp` takes the client's MCP servers and offers sign-in over
the protocol (S15). Its terms bar competing products and do not mention ACP
(S17).

## 3. Not now

| Program | Deciding reason |
|---|---|
| Muse Code | File edits inside the workspace pass in every mode (S3); a user's test agrees (S4) |
| Junie | Ordinary edits inside the project are not among the things that ask (S19) |
| Factory Droid | Reported: a listing command with a redirect wrote a file unasked (S20). Its terms bar serving third parties (S21) |
| Auggie | Its licence bars integration into distributed software without permission (S22) |
| Cortex Code | New files are usually approved without asking (S23) |
| IBM Bob | Approvals live in a file shared with its editor (S24); no way to leave them behind was found |
| Poolside | A repository's approvals are added to the person's (S25) |
| pi ACP, crow-cli | No question for edits or commands (S32, S33) |
| fast-agent | Asks only when it works through the client's files and terminal, which Atlas does not offer (S34) |
| DeepAgents, VT Code, Stakpak, Minion Code | They do not use the client's MCP servers, so Atlas's map tools would be missing (S35, S36, S37, S38) |
| Harn | Refuses a session that carries MCP servers (S40) |
| Dirac | Commands it calls harmless run unasked (S39) |
| Codebuddy Code | Its agreement bars use through software the maker has not authorised (S41) |
| Qoder CLI, DimCode | Their terms appear to bar automated reading (S42, S43); a person reads them |
| Nova | Nothing about ACP was found (S44) |
| Corust Agent | No source and no description (S45) |

**Muse Code.** Meta documents its use from other editors, with four modes, the
client's MCP servers and a sign-in the client can open, and calls it
experimental (S2). It is on by default since 1.4.16 (S1). A hook
can force the question, but a hook that fails lets the call go on (S5),
so it is no gate. The terms bar redistribution and competing products
(S6); we found nothing that forbids starting it.

## 4. Holding the folder shut instead

Measured by us on 26 December, macOS 27.3, with `/usr/bin/sandbox-exec` and one
rule that refuses writes below a trial folder. Atlas already starts one program
under this command to keep it off the network
([decision](../records/decisions/2026-11-23-work-status-session-list-no-network-929c2179-7882-4c40-a4bc-83cfbb2612cf.md)).

| Tried from inside the fence | Result |
|---|---|
| Write, delete, move a file in | refused |
| Write from a child of a child process | refused |
| Write through a symbolic link, or make a hard link | refused |
| Write from a process that outlives its parent | nothing written |
| Read the folder; write elsewhere | works |
| Added start time, ten runs | about 0.012 s each |

So a program that never asks can be kept from changing the map. What this does
not do:

- It does not let an approved edit through. The agent would work on a copy, and
  Atlas would show the difference and write what the person accepts. That fits
  Muse Code and pi ACP, whose edits do not wait for an answer.
- It does not stop sending: the program needs its network, so whatever it may
  read it may send. Secret files need a rule of their own.
- It was not tried against a helper that already runs outside the fence, such as
  a container service, and no real agent ran under it.
- Apple marks the command as deprecated. Windows and Linux need another way.

**What we suggest (our inference).** Build the copy and the fence once, for every
program, and keep asking as an extra where a program does it well. Try it first
with Muse Code, which is a program that cannot be hosted otherwise.

## What stays unconfirmed

- Every behaviour in sections 1 to 3. The recordings listed in yesterday's file,
  section 4, settle them.
- Whether a question reaches the client before the file is on disk.
- Most pages were read through a fetching tool's summary, and the opposite claim
  was not searched for every program. The fifteen claims that decide a verdict
  were read again against their links by an agent that had not seen this file:
  fourteen held, and the fifteenth (GLM Agent's MCP calls) held in its source.
- Which plan Grok Build needs, and the terms behind GLM Agent's key.
- Our reading of the Qoder and DimCode terms. Their documentation had been
  opened before the terms were; nothing from it is used here.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Muse Code: change log](https://dev.meta.ai/docs/muse-code/changelog) | Meta, undated | 2026-12-26, part | No open licence seen; facts only | ACP on by default since 1.4.16 | ours | rule |
| S2 | [Muse Code SDK: editors over ACP](https://meta-models.github.io/muse-code-sdk/1.5/guides/editors-acp/) | Meta, undated | 2026-12-26, part | Repository MIT | Start, four modes, MCP servers, sign-in, experimental state | ours | rule |
| S3 | [Muse Code: permissions](https://dev.meta.ai/docs/muse-code/permissions) | Meta, undated | 2026-12-26, part | No open licence seen; facts only | File edits in the workspace pass in any mode | ours | rule |
| S4 | [muse-code-sdk issue 86](https://github.com/meta-models/muse-code-sdk/issues/86) | A user, undated | 2026-12-26, part | GitHub terms; facts only | The same seen in a test that did not use ACP | ours | measured |
| S5 | [Muse Code SDK: hook events](https://meta-models.github.io/muse-code-sdk/1.5/guides/plugins/reference/hook-events/) | Meta, undated | 2026-12-26, part | Repository MIT | A hook can force the question; a failed hook lets the call go on | ours | rule |
| S6 | [Meta developer terms](https://dev.meta.ai/legal/terms-of-service) | Meta, 2026-12-02 | 2026-12-26, part | Terms; facts only | No redistribution, no marks, no competing product | ours | rule |
| S7 | [Grok Build: change log](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-shell/CHANGELOG.md) | xAI, undated | 2026-12-26, part, api | Apache-2.0 | The public source stops at 1.0.45 | ours | asserted |
| S8 | [Grok Build: agent mode](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/15-agent-mode.md) | xAI, undated | 2026-12-26, part, api | Apache-2.0 | Start command; questions are part of ACP | ours | rule |
| S9 | [Grok Build: permissions](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/22-permissions-and-safety.md) | xAI, undated | 2026-12-26, part, api | Apache-2.0 | Default mode, order of rules, remembered grants, folder trust | ours | rule |
| S10 | [Grok Build: session setup in source](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-shell/src/agent/mvp_agent/session_setup.rs) | xAI, undated | 2026-12-26, part, api | Apache-2.0 | Per-session values; MCP servers from the client | ours | asserted |
| S11 | [Grok Build: Claude settings in source](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-permission-rules/src/claude_settings.rs) | xAI, undated | 2026-12-26, part, api | Apache-2.0 | It reads Claude's settings from the home folder | ours | asserted |
| S12 | [Grok Build: configuration](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/05-configuration.md) | xAI, undated | 2026-12-26, part, api | Apache-2.0 | The folder variable moves settings and grants | ours | rule |
| S13 | [Grok Build: sign-in storage in source](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-login/src/storage.rs) | xAI, undated | 2026-12-26, part, api | Apache-2.0 | A second variable names the sign-in file | ours | asserted |
| S14 | [xAI terms of service](https://x.ai/legal/terms-of-service) | xAI, undated | 2026-12-26, refused | Not read | nothing | none | none |
| S15 | [Devin CLI: commands](https://docs.devin.ai/cli/reference/commands.md) | Cognition, undated | 2026-12-26, part | No open licence seen; facts only | Start, sign-in, MCP servers, mode variable | ours | rule |
| S16 | [Devin CLI: permissions](https://docs.devin.ai/cli/reference/permissions.md) | Cognition, undated | 2026-12-26, part | No open licence seen; facts only | The normal mode asks; the person's rules outrank the project's | ours | rule |
| S17 | [Cognition platform terms](https://cognition.com/legal/platform-terms-of-service) | Cognition, 2026-11-16 | 2026-12-26, part | Terms; facts only | No competing product; ACP is not mentioned | ours | rule |
| S18 | [GitLab Duo CLI: use](https://docs.gitlab.com/user/gitlab_duo_cli/use/) | GitLab, undated | 2026-12-26, part | CC BY-SA 4.0 | ACP is an experiment; asks per tool; no automatic mode | ours | rule |
| S19 | [Junie CLI: action allowlist](https://junie.jetbrains.com/docs/action-allowlist-junie-cli.html) | JetBrains, undated | 2026-12-26, part | No open licence seen; facts only | What asks; ordinary project edits are not listed | ours | rule |
| S20 | [factory issue 135](https://github.com/Factory-AI/factory/issues/135) | A user, undated | 2026-12-26, part | GitHub terms; facts only | A listing command with a redirect wrote a file unasked | ours | measured |
| S21 | [Factory terms](https://factory.com/legal/terms) | Factory, 2026-11-06 | 2026-12-26, part | Terms; facts only | No serving of third parties, no similar product | ours | rule |
| S22 | [Auggie: licence](https://github.com/augmentcode/auggie/blob/main/LICENSE.md) | Augment, undated | 2026-12-26, part, api | Own licence; facts only | No integration into distributed software without permission | ours | rule |
| S23 | [Cortex Code: security](https://docs.snowflake.com/en/user-guide/cortex-code/security) | Snowflake, undated | 2026-12-26, part | No open licence seen; facts only | New files are usually approved without asking | ours | rule |
| S24 | [IBM Bob: approval settings](https://bob.ibm.com/docs/shell/configuration/approval-settings) | IBM, undated | 2026-12-26, part | No open licence seen; facts only | Approvals sit in one file shared with the editor | ours | rule |
| S25 | [Poolside: permissions](https://docs.poolside.ai/permissions.md) | Poolside, undated | 2026-12-26, part | No open licence seen; facts only | Repository and personal approvals are added together | ours | rule |
| S26 | [GLM Agent: source](https://github.com/stefandevo/glm-acp-agent/blob/b0d89f90b5/src/tools/executor.ts) | GLM Agent authors, 2026-12-20 | 2026-12-26, part, api | Apache-2.0 | Asks for writes, edits and commands; MCP calls run unasked | ours | asserted |
| S27 | [siGit Code: source](https://github.com/getsigit/sigit/blob/4b0368bdea/crates/cli/src/permissions.rs) | siGit authors, 2026-12-12 | 2026-12-26, part, api | Apache-2.0 | Asks by default, also for tools it does not know | ours | asserted |
| S28 | [Kilo: source](https://github.com/Kilo-Org/kilocode/blob/d2870f279c/packages/opencode/src/agent/agent.ts) | Kilo, 2026-12-23 | 2026-12-26, part, api | MIT | Edits are allowed by default; rules can make them ask | ours | asserted |
| S29 | [MiniMax Code: source](https://github.com/MiniMax-AI/minimax-code/blob/83d6ef829e/packages/agent-modules/permission/src/permission-core.ts) | MiniMax, 2026-12-07 | 2026-12-26, part, api | MIT | A rule for a whole tool is read before the project exception | ours | asserted |
| S30 | [Kimchi: source](https://github.com/getkimchi/kimchi/blob/6d927e96fa/src/extensions/permissions/index.ts) | Kimchi authors, 2026-12-23 | 2026-12-26, part, api | Apache-2.0 | Starts in an automatic mode; a variable sets the asking one | ours | asserted |
| S31 | [Autohand Code: source](https://github.com/autohandai/code-cli/blob/e278a4c067/src/modes/acp/permissions.ts) | Autohand, 2026-12-22 | 2026-12-26, part, api | Apache-2.0 | An option labelled as once lasts for the session | ours | asserted |
| S32 | [pi ACP: source](https://github.com/svkozak/pi-acp/blob/47dacdf96e/src/acp/session.ts) | pi ACP author, 2026-12-09 | 2026-12-26, part, api | MIT | No question for edits or commands | ours | asserted |
| S33 | [crow-cli: source](https://github.com/crow-cli/crow-cli/tree/3def0967b8/src/crow_cli/client) | crow-cli authors, 2026-12-24 | 2026-12-26, part, api | MIT | No question found in the agent's code | ours | asserted |
| S34 | [fast-agent: source](https://github.com/evalstate/fast-agent/blob/3bdf493b0d/src/fast_agent/acp/server/session_runtime.py) | fast-agent authors, 2026-12-20 | 2026-12-26, part, api | Apache-2.0 | Asks only through the client's own files and terminal | ours | asserted |
| S35 | [DeepAgents: source](https://github.com/langchain-ai/deepagentsjs/blob/358ff48a18/libs/acp/src/server.ts) | LangChain, 2026-12-22 | 2026-12-26, part, api | MIT | The client's MCP servers are not read | ours | asserted |
| S36 | [VT Code: source](https://github.com/vinhnx/VTCode/tree/123c2e499a/vtcode-acp/src/zed/agent) | VT Code author, 2026-12-24 | 2026-12-26, part, api | MIT or Apache-2.0 | The client's MCP servers are ignored | ours | asserted |
| S37 | [Stakpak: source](https://github.com/stakpak/agent/blob/760cd2b598/cli/src/commands/acp/server.rs) | Stakpak, 2026-06-10 | 2026-12-26, part, api | Apache-2.0 | The client's MCP servers are not read | ours | asserted |
| S38 | [Minion Code: source](https://github.com/femto/minion-code/blob/bd4cf5988e/minion_code/acp_server/hooks.py) | Minion Code author, 2026-03-07 | 2026-12-26, part, api | AGPL-3.0; facts only | The client's MCP servers are kept and not used | ours | asserted |
| S39 | [Dirac: source](https://github.com/dirac-run/dirac/blob/0846c9f030/src/shared/AutoApprovalSettings.ts) | Dirac, 2026-12-24 | 2026-12-26, part, api | Apache-2.0 | Commands it calls harmless run unasked | ours | asserted |
| S40 | [Harn: source](https://github.com/burin-labs/harn/tree/7a5d25f604/crates/harn-serve/src/adapters/acp) | Burin Labs, 2026-12-24 | 2026-12-26, part, api | Apache-2.0 | A session that carries MCP servers is refused | ours | asserted |
| S41 | [CodeBuddy agreement](https://www.codebuddy.cn/agreement) | Tencent Cloud, undated | 2026-12-26, part | Terms; facts only | No use through software it has not authorised | ours | rule |
| S42 | [Qoder terms](https://qoder.com/product-service) | Qoder, undated | 2026-12-26, terms page | Terms bar automated extraction, as read by one machine | nothing about the program | none | none |
| S43 | [DimCode terms](https://dimagent.cn/terms) | DimCode, undated | 2026-12-26, terms page | Terms bar crawlers, as read by one machine | nothing about the program | none | none |
| S44 | [Nova: source](https://github.com/Compass-Agentic-Platform/nova/blob/4c53e2f043/README.md) | Compass, 2026-03-06 | 2026-12-26, part, api | MIT | A manual mode; nothing about ACP | ours | asserted |
| S45 | [Corust Agent: source](https://github.com/rustingai/corust-agent-release/tree/6222c2a600) | Corust, 2026-05-13 | 2026-12-26, part, api | GPL-3.0-or-later; facts only | No source and no description | ours | asserted |
