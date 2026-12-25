---
title: "One rule says which requests of an agent wait for a person"
doc_type: improvement
status: current
area: agents
date: 2026-12-25
result: "not measured in time; the rule's code grew (343 lines to 697), and one line for each tool now decides for every agent"
---

# One rule says which requests of an agent wait for a person

## The problem

Most writes an agent makes in the folder apply at once. Others wait on a card, where a person allows or
refuses them. Three TypeScript files each held a part of that rule, and Rust had a tool list of its own, so
a change could miss one. The page also decided for the built-in agent, whose turn already ran in Rust.

## What we did

The rule is now one Rust crate, `src-tauri/crates/turn-judge` (named `agent-writes` when this was written). Its `src/tool_table.rs` has one line for
each tool; a tool without a line waits. The built-in agent's turn asks it directly, and the page only says
whether "Ask before every write" is on. For the hosted agents (Claude, Codex) the page asks Rust one typed
question, and no answer means a card.

At first the page still let three requests through by itself: a read in the folder, a look into the code
folder, and an edit in a fix's own copy. A second change the same day moved those too. Rust now also finds
out by itself where a file lies, which the page used to carry from one question to the next.

## What it saved

Not measured in time, and **the code grew**: from 313 lines in three files and 30 in a helper to 697, with 65
lines of tests beside them and a 37-line client in the page. `ask-permission.ts` went from 401 lines to 404.
The gain is one place to change, and a decision for the built-in agent that the page cannot make.

## What we compared it with

The old rule, twice:

- **As data.** Before it was removed, its answers were recorded: 750,780 for 43 tools, and 2,801 for
  requests of hosted agents. A test holds the new rule to them.
- **At random.** For the first change, an independent review put about 1.42 million random requests to both rules. About 61,000
  were applied, and none was answered differently. For the second, the writer put 1,000,000 to both: the
  new rule allowed nothing the old one did not, and asks in one more case, a path with an invisible character.

The review also planted 26 mistakes, and the rule's tests caught 22. Of the other four, one changes nothing,
two are stopped by another check, and one needs a folder whose own name holds an invisible character.

**Record the old behaviour as data before you move a rule. Then let someone else compare at random:** a table
holds only the cases its author thought of.

## What it can miss, and when to go back

**The move brought one fault, beside the rule, where neither comparison looked.** Gemini numbers its calls
anew in every reply, so a waiting write could get the id of an applied one. The map then waited for the
folder watch. The review found it, and it was repaired before landing.

Two cases are stricter: a write now waits when "Ask before every write" is switched on while other people's
changes are set aside, and when its arguments hold half an emoji (half of a surrogate pair).

Not finished: the list of tools that only read stands twice, in the crate and in the page's
`atlas-tool-policy.ts`, which names a request for its card. No one else has reviewed the second change yet.

The browser tests passed (306, with 99 skipped). The installed app and a real agent were not tried. Look
again if `cargo test -p turn-judge` shows an answer nobody meant to change.

## Where the idea came from

The rule in `AGENTS.md`: what the app and agents share goes in Rust. Recording first was done before, for
[the list of connected tools](the-connected-tools-are-read-and-changed-in-one-place.md).

## Commits or pull requests

`5349b35e70` (the rule, the recorded answers), `53b70fed87`, `612639a521`, `0262c9678c`, `b57c024e15`,
`3db51ac36b`, `556b12972a`; the fault: `f5486df932`; not on `main` when this was written. Lines are counted
at `59603bca5e` and `f5486df932`, recorded answers in the crate's two tables. The review's and the browser
run's reports are not in the repository. Second slice of S15, after
[the turn that goes on](a-turn-goes-on-when-its-screen-is-left.md).
