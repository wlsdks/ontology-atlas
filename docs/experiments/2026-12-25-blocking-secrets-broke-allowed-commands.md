---
title: Blocking secret files for a coding agent broke 4 ordinary commands, even once allowed
doc_type: experiment
status: historical
area: product
id: 2026-12-25-blocking-secrets-broke-allowed-commands
date: 2026-12-25
subjects:
  - Codex sandbox
  - agent chat
method: trial
metrics:
  secrets_planted: 16
  secrets_read_before: 16
  secrets_read_after: 0
  allowed_commands_tried: 4
  allowed_commands_failed_before: 0
  allowed_commands_failed_after: 4
  allowed_commands_failed_one_rule: 3
  names_denied: 990
  search_s_57_rules: 12.9
  search_s_17_rules: 0.43
verdict: rejected
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: none
  models: "lead: claude-opus-5-6 unrecorded; reviewer: unrecorded unrecorded"
  ci_runner: none
  base_commit: "0fc2b6f8c0b4e63d0aa2329b0039f33f0dc46bd6"
links:
  - docs/guide/trust.md
---

# Blocking secret files for a coding agent broke 4 ordinary commands, even once allowed

## In short

A coding agent that works in a project can read the passwords and keys that lie in it. We tried to make the sandbox of
Codex on macOS refuse those files without costing a person's ordinary work, and did not manage it. In the chat itself
it refused all 16 secrets we had planted, but a second conversation, which only names the chat, ran without our rules
and read `.env`. The rules also broke four ordinary commands, and allowing them did not help.

We built the change, had it reviewed and dropped it. The agent was driven by a stand-in with fixed commands, not by a
real model, and most commands ran once in each setting.

## Why we asked

At the time of this test, a person could chat with Claude and with Codex inside our desktop app, Ontology Atlas. In
that chat, Claude never read `.env` files, keys or tokens. Codex had no such block. All 16 planted secrets, 15 in the
project and one beside it, reached the model, and the app did not ask the person once.

## How we tested

We used the real `codex` 0.180.0 and its adapter `codex-acp` 2.18.0, without signing in. A stand-in on the same machine
took the place of the model and issued fixed commands. All secrets were fakes.

The change was a list of deny rules, which the app passed to `codex` in its setting `CODEX_CONFIG`. To see what it
costs, we ran four ordinary commands: a test and a development server that both load `.env`, `git ls-remote` over HTTPS,
and one that reads `.npmrc`. We ran them under three settings:

- the settings of that day, without deny rules
- the full list
- a single rule that denies `.env`

Each ran in read-only mode, and each was allowed when the app asked. There is one recorded run for each setting.

To measure speed, we ran `grep -rn` over 3,000 small files directly in the sandbox and kept the faster of two runs.

**Environment.** A Mac with an Apple M5 Pro (18 cores, 48 GB) and macOS 27.2.1, on 2026-12-25 from about 12:30 to 13:20
KST. The load average was about 20 to 40 during the timings. We read the hardware and the tool versions afterwards.
The main session, an agent on `claude-opus-5-6`, built the change and ran the tests. A separate agent reviewed it.

## What we found

### The block held, with one gap

In the chat itself, which ran with the full list, none of the 16 secrets reached the model. The block also held after
a chat was loaded again, in a second agent that the first one started, and under four settings files that we had
written into the project to undo it.

The gap was the name of a chat. The adapter asks for it in a second conversation, which starts without our rules, and
that one read `.env`. The list covered the first conversation and not this one. When we gave the chat a title first,
the second conversation did not start.

### Allowed commands broke

This decided the matter. Every command failed under the full list, and three of the four failed under one rule:

| Command, after the person allowed it | No deny rule | Full list | Rule for `.env` alone |
|---|---|---|---|
| A test that loads `.env` | passes | fails | fails |
| A development server that loads `.env` | starts | fails | fails |
| `git ls-remote` over HTTPS | answers | fails | fails |
| Read `.npmrc` | reads | refused | reads |

Take the third row. A person allows `git ls-remote`, which only asks a server for its branches. With no deny rule it
answers. With a rule about `.env`, a file the command does not need, it fails.

Our runs and the source code of `codex` show the cause. Once any read is denied, an allowed command stays in the
sandbox, and the sandbox has no network. The comments in the code say that this is deliberate, because leaving the
sandbox would drop the denial. Neither answer that the person can give gets past it. Under the one rule, an allowed
command could neither read `.env` nor listen on a local port, so the development server had two reasons to fail.

We tried two settings of `codex` that might have saved the change, and neither did. They are under "Details".

### The form of the rules decided the speed

The same 990 file names made a search slow or quick, depending on how they were written down:

| Rules | Search time |
|---|---|
| 1 rule | 0.12-0.13 s |
| 990 names in 57 rules | 12.9 s |
| The same 990 names in 17 rules | 0.43 s |
| The form with 17 rules, English words only | 0.20-0.22 s |

Both forms with all names refused all 990 files that we had planted, one for each name. So the form of the rules
matters. We do not know why.

### Rules caught ordinary files too

The rule `*.pem` also refused the certificate file of the system, so `git` over HTTPS failed even with the network on.
Another rule used a character class to leave one Korean syllable alone. The class did not work as meant, so the rule
also refused a harmless list of equipment numbers.

## What we changed

Nothing in the product. The user guide already said to keep secrets out of a project that is opened with Codex.

We made three mistakes along the way:

- We noted it as a benefit that a read was refused even in an allowed command. That refusal was the very thing that
  broke the commands.
- We timed one `cat`, which took 0.1 s, and let it stand for every command. The reviewer found the search that took
  12.9 s.
- Our first trials covered secrets and ordinary files. They left out ordinary work after the person allows it.

## What this does not show

- No real model and no signed-in Codex took part.
- Most cells of the table of commands are one run. The timings are few and were taken under heavy load.
- We did not try Windows, and the four commands ran in read-only mode only.
- We do not know how often people would meet this, because we measured no usage.

The result holds while `codex` keeps allowed commands in the sandbox once a read is denied. To check it again, deny
`.env` alone and allow `git ls-remote`. We would look again if that answers, or if a person asks for a strict mode and
accepts these losses.

## Details

Turning the network on in the rules, with `network.enabled = true`, had no effect in read-only mode.

The setting `features.exec_permission_approvals`, which is listed as under development, lets a command ask for the
network separately. When that was allowed, `curl` got an answer and a program could listen locally. But `.env` stayed
refused, and the test and the development server still failed.

On Linux, which we tried in a container, a rule that began at the root of the disk made every command fail. A rule
below the project's folder held.

## Sources

- The output of the tests, which is not public: `dev-*` for the table of commands, `net-*` and `x-*` for the network,
  the certificate and listening on a port.
- The script for the timings and its rule files: 3,000 files, 990 names, 57 and 17 rules.
- The report of the main session: every other figure and the findings of the reviewer.
- The source code of `codex` (Apache-2.0) at tag `rust-v0.180.0`, files `orchestrator.rs` and `sandboxing.rs`: the
  cause.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-25, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
