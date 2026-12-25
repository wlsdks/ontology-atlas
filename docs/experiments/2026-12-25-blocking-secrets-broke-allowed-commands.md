---
title: Blocking secrets also broke commands we allowed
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

# Blocking secrets also broke commands we allowed

## Question

Can Atlas make Codex's own macOS sandbox refuse secret files, as Claude is refused them, without costing a
person's ordinary work? No. The sandbox refused all 16 planted secrets, but four ordinary commands that
worked before then failed, even when allowed. We built the change, had it reviewed and dropped it.

## Why it mattered

In the app's agent chat, Claude never reads `.env` files, keys or tokens. Codex has no such block: all 16
planted secrets, 15 in the project and one beside it, reached the model with no card.

## Method

1. **Setup.** The real `codex-acp` 2.18.0 adapter and `codex` 0.180.0, not signed in. A stand-in model on the
   same machine issued fixed commands. All secrets were fakes.
2. **Change.** A permission profile of deny rules, passed in `CODEX_CONFIG`.
3. **Ordinary work.** The same four commands under today's settings, the full profile and a profile that
   denies `.env` alone, in read-only mode, each allowed on its card. One recorded run per setting.
4. **Speed.** `grep -rn` over 3,000 small files, run directly in the sandbox. The script keeps the faster of
   two runs.

The lead, a model, built the change and ran the probes; a separate agent reviewed it. All arms ran on one
machine.

Environment: 2026-12-25, about 12:30 to 13:20 KST, load about 20 to 40 during the timings. Hardware and tool
versions were read afterwards; `none` means not recorded or unused.

## Results

**The block held.** None of the 16 secrets reached the model. It also held after a chat was loaded again, in a
child agent, and under four project settings files written to undo it.

There was one gap: the adapter names a chat in a second conversation that starts without the profile, and
that one read `.env`. Giving the chat a title first kept it from opening.

**Allowed commands broke.** This decided it.

| Command, after Allow | Today | Full profile | `.env` rule alone |
|---|---|---|---|
| Test that loads `.env` | passes | fails | fails |
| Dev server that loads `.env` | starts | fails | fails |
| `git ls-remote` over HTTPS | answers | fails | fails |
| Read `.npmrc` | reads | refused | reads |

Cause, **shown** by the runs and by the source of `codex`: once any read is denied, an allowed command stays
in the sandbox with the network closed. Its comments say this is deliberate, since leaving the sandbox
would drop the denial. Neither answer on the card gets past it. Under the `.env`
rule alone, an allowed command could neither read `.env` nor listen on a local port, so the dev server had two
reasons to fail.

Two settings did not rescue it. `network.enabled = true` in the profile did not open the network in read-only
mode. `features.exec_permission_approvals`, listed as under development, lets a command ask for the network
on a second kind of card. With that card allowed, `curl` got an answer and a local listen worked, but `.env`
stayed refused, and the test and the dev server still failed.

**The form of the rules decided the speed.**

| Rules | Search time |
|---|---|
| 1 rule | 0.12-0.13 s |
| 990 names in 57 rules | 12.9 s |
| The same 990 names in 17 rules | 0.43 s |
| 17-rule form, English words only | 0.20-0.22 s |

Both full forms refused all 990 planted files, one per name. That the form matters is **shown**; why is
**unknown**.

**Patterns caught ordinary files.** `*.pem` also refused the system's certificate file, so `git` over HTTPS
failed even with the network open. A character class meant to spare one Korean syllable did
not, so a list of equipment numbers was refused.

**Linux, in a container.** A rule from the root of the disk made every command fail; one under the
project's folder held.

## What we changed

Nothing shipped. The user guide already says to keep secrets out of a project opened with Codex.

The lead made three mistakes:

- Refusing a read even in an allowed command was noted as a benefit. It was the fault.
- One `cat`, at 0.1 s, stood for every command in the timing. The reviewer found the 12.9 s search.
- The first trials covered secrets and ordinary files, not ordinary work after Allow.

## What it does not show

- **A real session.** No real model and no signed-in Codex took part.
- **Variance.** Most cells of the command table are one run, and the timings are few, under heavy load.
- **Other systems and modes.** Windows was untried; the four commands ran in read-only mode only.
- **How often people would hit this.** No usage was measured.

The result holds while `codex` keeps allowed commands in the sandbox once a read is denied. To recheck, deny
`.env` alone and allow `git ls-remote`: look again if it answers, or if a person asks for a strict mode and
accepts these losses.

## Sources

- Probe outputs `dev-*`: the command table. `net-*` and `x-*`: the network, certificate and listen results.
- The timing script and rule files: 3,000 files, 990 names, 57 and 17 rules.
- The lead's report: every other figure and the reviewer's findings.
- `codex` source (Apache-2.0) at tag `rust-v0.180.0`, `orchestrator.rs` and `sandboxing.rs`: the cause.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
