---
title: Experiment posts
doc_type: index
status: current
area: process
---

# Experiment posts

An experiment is a test with a measured result of a name, agent, formation,
gate, harness or product change. Each one gets one post in this folder, written
like a short blog post but holding only facts with a named source. The posts
are the data future agent and harness work learns from, so they accumulate and
are never thinned.

The `tech-writer` agent owns this folder. The lead calls it last, before
reporting work as done; it writes the post from the run logs, transcripts,
pull requests and script output of the work, and names each source.

## Permanent

A committed post is never deleted, renamed or rewritten. A result that changes
is a new post that cites the old one. The only edit a committed post accepts is
one appended line per later post:

```md
Follow-up (YYYY-MM-DD): <what changed> [newer post](YYYY-MM-DD-slug.md).
```

`pnpm decisions:check` enforces this against the branch base (CI runs it when a
post changes), and `pnpm docs:move` never rewrites a post. Decisions, change
facts and releases stay in `docs/records/`; a post links them.

## Format

Name a post `YYYY-MM-DD-<slug>.md`; `pnpm doc:new -- --type=experiment
--area=<area> --slug=<slug>` writes one from `docs/.templates/experiment.md`.
The body has these sections, in this order:

1. **Question**: what the experiment asked, in one or two sentences.
2. **Why it mattered**: the problem or decision that needed the answer.
3. **Method**: who ran what, on which input, how many times. **Environment**:
   the machine, tools, load and agent models the run used are the post's
   `environment` frontmatter, printed by `pnpm experiments:env --sample 2 --
   <command>` around the measured run, so a reader can repeat it on the same
   footing.
4. **Results**: the numbers, each with its unit, why it is so and what shows
   that: **shown** (the data separates this cause from others), **likely** (it
   fits, others are not excluded) or **unknown**.
5. **What we changed**: the pull request, rule or decision that followed.
6. **What it does not show**: the limits. Name single-shot or thin evidence as
   such, and every number that is an estimate.
7. **Sources**: the run logs, transcripts, pull requests, specs, decisions or
   script output behind each number.

Every number comes from a named source. A rounded or estimated figure says so
(`~` or "about"); none is invented. Keep a post under 900 words.

Cite a pull request, a decision UUID or a commit rather than a repository path
in backticks or a link: a post is never rewritten, so a later `pnpm docs:move`
could not repair it. Another post is the exception, since posts never move. Paths may appear in the `links` list, which no check
resolves.

## Frontmatter

The frontmatter is the aggregation schema. `pnpm docs:meta` checks it and
`pnpm experiments:list` prints every post's fields as one JSON array, the data
source a Harness view reads.

| Key | Value |
|---|---|
| `title`, `doc_type: experiment`, `status: historical` | The common document keys; a post records its date and is never re-statused |
| `id` | The file name without `.md` |
| `date` | The file name's date |
| `area` | `naming`, `agents`, `formation`, `gate`, `harness`, `docs` or `product` |
| `subjects` | The agents, tabs or gates tested |
| `method` | `five-second-test`, `audit`, `bar`, `team-vs-single`, `incident`, `trial` or `research` |
| `metrics` | A map of snake_case names to numbers, for example `tokens_k`, `cost_usd`, `faults_planted`, `faults_caught`, `false_alarms`, `unplanted_found`, `ratio_vs_single` |
| `verdict` | `adopted`, `rejected`, `inconclusive` or `fixed` |
| `environment` | Required from 2026-12-21; earlier posts are exempt and never gain it. A map with every key below; one that does not apply says `none`, never goes missing. Numbers: `cpu_cores`, `performance_cores`, `memory_gb`, `load_avg_1m_start`, `load_avg_1m_max` (sampled during the run), `concurrent_agent_sessions`, `worktrees`. Strings: `chip`, `os`, `node`, `pnpm`, `rustc`, `models` (`role: model effort` pairs joined by `; `, for example `"lead: opus xhigh; implementer: opus high"`), `ci_runner`, `base_commit` (the commit hash the run started from) |
| `links` | Pull requests, specs, decisions and records |

`pnpm experiments:env` prints the `environment` map ready to paste; with
`--sample <seconds> -- <command>` it reads the 1-minute load every `<seconds>`
seconds while the command runs and reports its wall seconds and exit code.
`concurrent_agent_sessions` counts the person's running `claude` and `codex`
programs; subagents run inside their session and are not counted. Its `models`
line lists every configured agent role: keep the roles that ran and add the
lead's.

Reuse an existing metric name before coining one, so the same quantity
aggregates across posts. Give units in the name (`_k` for thousands of tokens,
`_usd`, `_days`).

## Publishing

Posts may be published as an engineering blog. The `tech-writer` agent's
"Writing for publication" and "Publication hygiene" rules apply, and
`pnpm experiments:publish-check` runs before a post's commit, since a
committed post is never rewritten.

Tools and models we used may be named as plain identification ("ran with X
1.2"). Each owner sets its own spelling, symbol and notice, so follow the row:

| Name | Spelling | Symbol | Footer notice |
|---|---|---|---|
| Node.js | Exactly `Node.js`, as an adjective: "the Node.js runtime"; never plural or possessive | ® on first mention | Yes |
| Tauri | `Tauri`, as an adjective: "the Tauri framework" | ® on first mention | Yes |
| Git | `Git`; the command stays `git` in code | ® or ™ on first mention (waived for informal writing; use it anyway) | Yes |
| Rust, Cargo, `crates.io` | As written here | None | No; never "official" |
| Claude, Claude Code | The exact model or product name and version | None: its owner forbids one | No |
| Codex and its models | The exact model name; no bare "GPT" | None | No; "written with", never "written by" |
| GitHub, GitHub Actions | Capital G and H, as written here; no logo | None | No |
| pnpm | All lower case | None (no policy found) | No |

The footer notice names no owner: "Node.js®, Tauri® and Git® are trademarks
of their respective owners.", listing only the names the post uses. Re-check the Tauri
brand guidelines, read only through summaries, before the first
publication; `publish-check` fails when a post names Node.js, Tauri or Git
outside code without a notice line that names it.
