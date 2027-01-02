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

## What stays and what may change

What a post measured is permanent: a committed post is never deleted or
renamed, and its frontmatter stays but for the title. A result that changes is
a new post that cites the old one. Three edits are allowed, each with a dated
line of its own after the footer, in this order:

| Edit | Line | Rule |
|---|---|---|
| A later post says more | `Follow-up (YYYY-MM-DD): <what changed> [newer post](YYYY-MM-DD-slug.md).` | The rest stays as it is |
| Better words | `Reworded (YYYY-MM-DD): the first version is in the repository's history.` | No number that the committed post did not have; what it lists may be counted in words, and a pull request, commit or link may be added as a source. No limit, lost arm or failed run left out |
| A wrong statement | `Correction (YYYY-MM-DD): <what it said, what is true, where that stands>`, beside a `Reworded` line | The text is put right too. Only this line may bring a new number, with its source or the sum it comes from; the text may then use it |

`pnpm decisions:check` enforces the mechanical part against the branch base (CI
runs it when a post changes), and `pnpm docs:move` never rewrites a post.
Decisions, change facts and releases stay in `docs/records/`; a post links them.

## The template

Name a post `YYYY-MM-DD-<slug>.md`; `pnpm doc:new -- --type=experiment
--area=<area> --slug=<slug>` writes one from `docs/.templates/experiment.md`.
`pnpm docs:meta` checks the title, the sections and their order, the length of
"In short" and the two closing lines.

**The reader** is a developer who has never seen this repository. They read the
title and "In short" and decide whether to go on.

**The title** says what was found, as a sentence with a subject and a verb, in
at most 90 letters. It names what was tested in words a stranger knows, and
where there is room the figure: "Agents told to write decisions down passed on
all 32". Not a question, a riddle, a round number of ours ("round 2"), an
internal name, or more than the runs showed.

| Section | What it holds |
|---|---|
| **In short** | One paragraph, or two, of 35 to 120 words, without a list: what we wanted to know, what we found (its size with a unit, how many runs), what we do now, and last the limit that weighs most. A gap in the data that touches the title belongs here. Write it fresh for each post |
| **Why we asked** | The situation that needed the answer, as one concrete case, with only what was known before the run |
| **How we tested** | Who ran what on which input, how many times, against what; what was fixed beforehand. The machine, tools and models in one **Environment** paragraph, from the post's `environment`; what was not recorded, say so |
| **What we found** | The result that answers the question first, held against the mark set beforehand, then the rest. One case shown in full: the input, what came out, what should have. One table or list for each comparison, a sentence above it that says what to see in it. Say of each cause, in the sentence itself, whether the data shows it (separates it from others), makes it likely (it fits, others are not excluded) or leaves it unknown: "probably", "we do not know why", never a mark such as "(shown)" |
| **What we changed** | The pull request, rule or decision that followed, or "Nothing" |
| **What this does not show** | The limits, the strongest first: few runs, one machine, estimates, the maker as the judge. Plain sentences; a list only where there are more than four |
| **Details** | Optional: full tables, every variant and run, notes on the method, what was not tried. Text a reader can skip and still be right |
| **Sources** | The logs, pull requests, specs, decisions or script output behind the numbers, and which of them are not public. People are named here alone, as authors of a paper |

Explain a word of ours where it first stands, or use the plain one. One idea a
sentence, one point a paragraph. All posts use the same words: **main session**
(the agent that talks with the person and hands out work), **helper agent**,
**coding agent**, **writing agent** (the one of a team that writes the
code), **planted bug** (one put in on purpose), **reply** (one answer
of a model, with its tool calls). Names of `metrics` stay as they are.

The reader sees the title and the text, and nothing else. So the text never
points at the frontmatter ("this post's data") or needs a table from "Details"
to be understood: it gives the value. What a column counts, in what unit and of
how many, stands above the table. A title's figures can be read off the table
below it. For each thing that acted, say who or what it was: a person, an agent,
a script. Two places that seem to disagree are explained where the second one
stands. A post stays while the code goes on. So a line at its end says
that it describes our work as it was on its date, and "now" or "still" means that
day. What happened later stands with its own date or commit.

Every number comes from a named source. A rounded or estimated figure says so
(`~` or "about"); none is invented. Keep a post under 900 words without tables
and "Details"; a post with two findings may take 1,200.

Cite a pull request, a decision UUID or a commit rather than a repository path
in backticks or a link, since `pnpm docs:move` leaves posts alone. Another post
is the exception: posts never move. Paths may appear in the `links` list, which
no check resolves.

**Environment.** `pnpm experiments:env --sample 2 -- <command>` around the
measured run prints the `environment` map, so a reader can repeat it on the
same footing.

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
`pnpm experiments:publish-check` runs before a post's commit.

Say who wrote a post as it was. The closing line, "Written by AI agents from the
sources above.", stands in each; when a person wrote or edited one, a second
sentence says what they did. Never write that somebody edited, reviewed or
approved a post unless a record shows it. A line that says who did not review a
post stays. Until 2027-01-02 most posts closed with "edited by the maintainer",
which the writer's brief dictated and no record shows; the rewording took it out.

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
