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
fixes:
  - "<full commit hash>"
---
## What went wrong
## Why nothing stopped it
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
| `fixes` | Full commit hashes of 40 or 64 characters, quoted. Anything else is not counted. |
| `## Each time` | One line per commit, starting with its hash. |
| `## Since then` | Last on the page, and only when needed: one line per change, its date first, for what the page says that is no longer true. The old words stay. |
| `found_by` | The agent that looked, named as on the button. |
| `looks` | The date of each finished look, quoted. The next look starts from the last one. A date that is no day, or lies in the future, is passed over. |
| `order` | The short names, worst first. A page it does not name comes last; a name without a page is ignored. |

- Field names and headings stay English in every language. The text is in the person's language.
- Hashes and dates are quoted, because YAML 1.1 tools can turn a short hash into a number.
- An unknown field or heading is kept and ignored. Pages of the two trial looks hold `stopped`, `check`,
  `could_stop_at` and `## The smallest check`, which left the form before it shipped.
- A later look adds commits to the page they fit, new pages, and the date and order in the overview. What
  is no longer true gets a line under `## Since then`. It changes no sentence, because nothing marks which
  words are the person's.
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
