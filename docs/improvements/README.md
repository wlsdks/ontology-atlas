---
title: Improvements
doc_type: index
status: current
area: process
---

# Improvements

Each file here describes one thing we made faster, lighter, more reliable or easier to work with:
what was wrong, what we did, what it saved and what it can miss. The reader saw none of the work.
[INDEX.md](INDEX.md) lists every file with its result.

Use one before you change the part it describes, so you know why it is the way it is. Use several
as the source for an article.

## When to write one

- A change that improves speed, memory, reliability or a way of working adds or updates its file
  here in the same change.
- One improvement, one file, also when it took several commits. A later change to the same thing
  updates the file. Git keeps the older text.
- Something we tried and dropped gets a file when the reason teaches something. Its `status` is
  `historical`, and the list says "no longer in use". When another improvement took its place, the
  `status` is `superseded` and `superseded_by` names that file.
- A routine fix, a rename or a saving too small to notice does not get a file.

```sh
pnpm doc:new -- --type=improvement --group=memory --area=map --slug=give-back-a-canvas
pnpm improvements:index
```

The folder is the group: `checks`, `app-speed`, `map`, `memory`, `agents-and-mcp`, `release`,
`reliability` or `ways-of-working` (`IMPROVEMENT_GROUPS` in `scripts/lib/docs/doc-types.mjs`).

## The shape

150 to 350 words. `title` says in plain words what is now true. `date` is the day the change was
made. `result` is one line for the list: what it saved, or "not measured".

| Heading | What it answers |
|---|---|
| The problem | What a person or we noticed, with the figure; why it is so, and what shows that: shown, likely or unknown |
| What we did | The idea in words a non-specialist follows, then the one or two files that hold it |
| What it saved | Before, after, how and when it was measured, on which machine, how many runs |
| What we compared it with | The other ways, and why not |
| What it can miss, and when to go back | What the improvement does not see, and the sign to undo it |
| Where the idea came from | Links, and the licence if a tool is used |
| Commits or pull requests | Where the figures above can be checked |

Keep every heading. Where nothing is known, write one honest line: "Not measured", "The commit
names no alternative".

## Rules

1. **Own words.** Copy no text, code, configuration or picture from a source. Link to it. Adapted
   code follows [`third-party-code.md`](../engineering/third-party-code.md).
2. **Real measurements only.** Every figure comes from a commit body, a pull request, a spec or a
   record, and the last heading says which. Never round up and never estimate without saying so.
   When two sources disagree, use the later measurement and say that the earlier one differs.
3. **Say what the figure is.** Time on the clock and processor time are different. A busy machine,
   a single run or a synthetic folder is part of the result.
4. **Nothing private.** No person's name, no e-mail address, no home folder, no other company's
   confidential matter, nobody's own folder content. Name a security fix only by its class.
5. **Plain sentences.** One word for one concept, no idioms. Explain a term the first time.

## The list

`pnpm improvements:index` writes [INDEX.md](INDEX.md) from the `title`, `result`, `date` and
`status` of each file. `pnpm docs:meta`, which runs before a push and on every pull request, fails
while the list differs. Lines are in file-name order, so two branches seldom write the same place;
when they do, `pnpm conflicts:resolve` writes the list again.
