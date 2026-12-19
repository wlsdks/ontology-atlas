---
title: Repeated fixes format
doc_type: contract
status: current
area: harness
stores: "repeated-fixes/*.md"
contract_version: 1
decisions: [25fbd2c5-1ad4-4808-ae26-ab8719571673]
enforced_by:
  - src/widgets/harness-setup/ui/checks-path/missed-request.test.ts
  - src-tauri/crates/vault-document/src/schema.rs
---

# Repeated fixes format

Pages about problems that were fixed only after they had been merged: one page per kind of problem and
one overview. An agent writes them when a person presses the button in Harness › Checks › After merge,
and the person may correct them. Atlas writes none of them. Why they exist is in
[the spec](../specs/2026-12-19-fixed-later.md).

The pages are ordinary Markdown in `repeated-fixes/` in the ontology folder, where Git keeps them and
everyone who has the folder can read them. A page is known by its `repeated_fixes_schema`, not by its
name. They carry no `kind:`, so none becomes a point on the map, and Atlas reports no missing kind for
them.

## The form

The request to the agent carries this form word for word, with the agent's name in `found_by`:

```text
repeated-fixes/<short-name>.md
---
repeated_fixes_schema: repeated-fixes/v1
title: "<what keeps going wrong>"
stopped: <nothing, past-cases, late or check>
check: "<the check's file; leave this line out unless stopped is late or check>"
could_stop_at: <edit, commit, push, pull-request, after-merge or person>
fixes:
  - "<full commit hash>"
---
## What went wrong
## Why nothing stopped it
## The smallest check
## Each time
- <full commit hash> <one plain sentence>

repeated-fixes/overview.md
---
repeated_fixes_schema: repeated-fixes-overview/v1
found_by: "<your name>"
looks:
  - "<date of this look, YYYY-MM-DD>"
order:
  - "<short-name of the worst group>"
---
```

## How it is read

| Part | Rule |
|---|---|
| `repeated_fixes_schema` | `repeated-fixes/v1` for a kind of problem, `repeated-fixes-overview/v1` for the overview. Another value is a format this version does not know, and the page is then an ordinary note. |
| `title` | What keeps going wrong, in words a person who does not read code understands. |
| `stopped` | `nothing`: no test covers it. `past-cases`: only the cases that happened are tested. `late`: a check fails on a new case too, but runs after `could_stop_at`. `check`: a check fails on a new case at or before `could_stop_at`. A check that never runs for such a change does not count. |
| `check` | The check's file. Required when `stopped` is `late` or `check`, left out otherwise. |
| `could_stop_at` | Where the smallest check would run: `edit`, `commit`, `push`, `pull-request`, `after-merge`, or `person` when only a person can see it. |
| `fixes` | Full commit hashes of 40 or 64 characters, quoted. Anything else is not counted. |
| `## Each time` | One line per commit, starting with its hash. |
| `## Since then` | Last on the page, and only when needed: one line per change, its date first, for what the page says that is no longer true. The old words stay. When a field was changed, the line gives its value before. |
| `found_by` | The agent that looked, named as on the button. |
| `looks` | The date of each finished look, quoted. The next look starts from the last one. A date that is no day, or lies in the future, is passed over. |
| `order` | The short names, worst first. A page it does not name comes last; a name without a page is ignored. |

- Field names, values and headings stay English in every language. The text is in the person's language.
- The values are words that YAML 1.1 tools leave alone: they turn `no` and `yes` into false and true, and
  can turn a short hash into a number.
- An unknown value reads as not stated. An unknown field is kept and ignored.
- A later look adds commits to the page they fit, new pages, and the date and order in the overview. It
  may set `stopped`, `check` and `could_stop_at` to what is true now, with a line under `## Since then`.
  It changes no sentence, because nothing marks which words are the person's.
- A look writes at most 12 new pages. There is no limit in total.
- What let someone read, change or run what they should not, or skipped a question for permission, is told
  in the conversation and stays out of the pages, also when it is an ordinary bug too: anyone who shares
  the folder can read them. Text lost by accident belongs in them. This is asked of the agent, not
  guaranteed.

## What reads it today

- `list_concepts`, `validate_vault` and the app's problem count report nothing for these pages.
  `get_concepts` says which of the two a page is and does not advise a `kind:`.
- A search finds them by their words, marked as pages that are no concept. The map and the wiki leave
  them out. The Library lists them with the other notes and does not offer them as documents to import.
- Harness › Checks reads the overview's dates to say where the next look starts. No screen lists the
  pages yet, and Atlas has not yet asked Git about the commits they name.
