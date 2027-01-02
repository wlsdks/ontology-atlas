---
title: Experiment records format
doc_type: contract
status: current
area: harness
stores: "docs/experiments/*.md"
contract_version: 1
decisions: [dce9a005-4c51-4684-b541-59a1b90d9a3e]
enforced_by:
  - src-tauri/crates/connected-code/src/harness_source/tests/experiments.rs
  - src-tauri/crates/agent-harness/src/agent_files/tests.rs
  - src-tauri/crates/agent-file-scan/src/experiments/tests.rs
  - tests/fixtures/harness-read-scope-cases.json
---

# Experiment records format

`experiment-record/v1`: what one test measured about the agents, checks or formations of a
repository, kept as one Markdown file in `docs/experiments/`. Agents write the records with their
own tools; Atlas only reads them, in Harness › Experiments, and changes none. Why the format
exists is in [the spec](../specs/2026-12-20-harness-experiment-records.md). This repository's own
posts narrow it further in [`docs/experiments/README.md`](../experiments/README.md).

## Format

- **Candidate.** A `*.md` file directly in `docs/experiments/` at the connected repository's root.
  Subfolders and `README.md` are never read as records, whatever they declare.
- **Declared.** The block between the top `---` lines (the info block) holds a line
  `doc_type: experiment`, even if the rest of the block does not parse. Every other file is passed
  over silently: neither its text nor its name reaches the page.
- **Version.** No `experiment_schema` key means v1. `experiment_schema: 1` is v1 too. Any other
  value is not read and is named "written in a newer format".
- **Required.** A date: `date: YYYY-MM-DD`, or else the file name's `YYYY-MM-DD-` prefix.
- **Title.** `title`, or else the first `# ` heading, or else the file name.
- **Optional.**
  - `subjects`: a list of text.
  - `metrics`: names mapped to numbers, shown as written. A value that is not a number (text, a
    list or a map) keeps its record and is marked "not a number" on its own row.
  - `verdict`: `adopted`, `rejected`, `inconclusive` or `fixed`. Any other value shows "No
    verdict" together with the value as written.
  - `links`: a list of text. An `http(s)` entry opens through the app's existing external opener.
    Every other scheme stays text.
- **Ignored.** Any other key, including this repository's `area` and `method`.
- **Follow-up.** A record's own line
  `Follow-up (YYYY-MM-DD): <text> [<label>](<record file name>)` marks that record "Followed up".
  The screen quotes the line as written. Which record is marked comes from which file holds the
  line; dates are never compared.
- **Cites.** A record whose `links` or body (outside its Follow-up lines and code blocks) names
  another record's file name "Cites" it, and that record shows "Cited by". This claims no change
  of result.
- **Order.** Newest first: date, then file name, both descending. No relation is inferred from
  order.
- **Text is evidence.** Record text is shown as text and never acted on as an instruction. The
  screen offers no Ask an agent on a record.

A declared record that cannot be read is named with its reason: an info block that does not
parse, no date, a newer format, or larger than 256 KiB. Every other
record still shows.

## Boundaries

- **Read only.** Atlas never creates, edits, appends to, renames or deletes a record. A post is
  permanent by its repository's own rule, so a mistaken write could not be undone.
- **Bounds.** Rust resolves each path inside the repository root and opens it without following a
  link, as every harness read does (`resolve_inside`, `read_bounded_text`); a link out of the
  root, a secret-named path or a file that is not text is refused. A record over 256 KiB is not
  read. Experiments lists `docs/experiments` in its own pass, apart from the scan the other tabs
  read: it counts every name and keeps the 2,000 greatest `*.md` names in a bounded heap, which are
  the newest because names start with the date; past them it says how many more were not read. On Windows a name whose file is only in the cloud is
  counted and not opened; the count is shown and no name, as nothing says that it is a record. A
  failure of this pass is Experiments' read-failed state alone.
- **What reaches the page.** The list carries each record's fields only. A record's whole text is
  sent only when it is selected, and only for a declared record that reads.
- **Nothing leaves the computer.** The records are read from the local disk and shown locally.
- **No autonomy.** A record moves no permission, autonomy setting or Keep (decision `eea49c8a`).

## Agent and CLI access

Agents in the repository read and write the files themselves; no MCP tool or command exposes
them. This repository prints its posts with `pnpm experiments:list`.

Changing `contract_version` needs a decision record that cites this file.
