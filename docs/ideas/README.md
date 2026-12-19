---
title: Ideas
doc_type: index
status: current
area: process
---

# Ideas

This folder holds features that nobody has decided to build yet. Each idea is one Markdown file.
An idea says who needs something, when, what we would give them and what would prove us wrong.
Nothing here is a promise, and nobody builds from it.

An idea that is chosen becomes a spec in `docs/specs/`. The spec says what to build; the idea file
stays as the record of why, and points at the spec.

## See the list

The list is the folder. This prints every idea with its state and its one sentence:

```sh
grep -H -E '^(title|status|description):' docs/ideas/*.md
```

There is no written list on purpose. A list kept by hand goes stale, and two branches that each add
an idea would both change it. `title`, `status`, `date` and `description` are there so that a
generated list can be added when the folder is too long to read.

## The states

An idea uses the `status` key every document here has.

| `status` | For an idea it means |
|---|---|
| `draft` | Written down. Nobody has decided or tested anything. |
| `current` | Being tested: someone is running the test the file names. |
| `superseded` | Chosen. `superseded_by` gives the path of its spec. |
| `historical` | Dropped. The first paragraph says when and why. |

## How an idea enters

```sh
pnpm doc:new -- --type=idea --area=harness --slug=short-name
```

Anyone may add one, from the owner's words, a walk through the app, a public talk or a paper. Half a
page is enough:

| Heading | What it answers |
|---|---|
| Person and moment | Who, doing what, saw what. Say when nobody was observed. |
| Problem | Why it hurts, and what they do about it today |
| Idea | What Atlas would do, in words a person who does not read code follows |
| What is new | What other tools already do, with links, and what they do not |
| What would prove it wrong | A test that can fail, cheap enough to run before building |

Write in plain words and explain a term the first time. Say where a figure comes from. Take the
mechanism of someone else's work, never its text, code or pictures, and link to it with the date you
read it.

An idea that looks strong grows in the same file: other ways to do it, the flow, the states, the
words on screen, the slices and how we would measure that it helps. The words on screen are written
in English here, because documents are English; the other languages go into `messages/` with the
spec.

## How an idea leaves

- **Chosen.** Write the spec (`pnpm doc:new -- --type=spec ...`). In the idea file set `status:
  superseded` and `superseded_by: docs/specs/<the spec>.md`. The spec links back. Changes go into
  the spec from then on.
- **Dropped.** Set `status: historical` and put the date and the reason first. Keep the file, so the
  same idea is not worked out twice.
- **Untouched for three months.** Read it again: test it, or drop it.

Who decides: the owner. An agent may write, test and recommend.
