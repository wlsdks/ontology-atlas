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
generated list can be added when the folder is too long to read. The order at the end of this page is
an opinion with a date, not the list.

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

## The order to try them in

One planner's opinion on 2026-12-19, not a decision. Rewrite it when a test comes back. The rule: first
the one whose next step costs a day or less and could end it. The ideas for Git have their own order at
the end.

1. **[Where a problem should have been stopped](where-a-problem-should-have-stopped.md).** Chosen the
   same day and now [a spec](../specs/2026-12-19-fixed-later.md). One pasted paragraph did most of it, and checks
   built for a kind stopped 5 of 28 past defects, so the spec suggests none. Looking for a kind in
   today's code passed its trial. Next: the owner's word to build the screen.
2. **[What the agent decided for you](what-the-agent-decided-for-you.md).** The trial is one
   instruction and two weeks of reading. It also belongs nearest to what Atlas is for: a settled
   choice becomes part of the map.
3. **[Atlas in the meeting](atlas-in-the-meeting.md).** Next: a pencil mark for each question about the
   project in five real meetings. It costs nothing and can end it. What it is really missing, answers from
   the map, the decisions and Git together, would serve more than meetings.
4. **[Build the same thing once](build-once-across-worktrees.md).** Large and measured, but others
   solve much of it. Next: turn on one free tool here and ask five people. One part is worth doing
   whatever happens: the planned clean-up must show the space that really comes back.
5. **[Trouble the agent never mentioned](trouble-the-agent-never-mentioned.md).** Small, because
   Improve exists. It waits for a count over 30 days of our own sessions.
6. **[Rules and checks that still earn their place](rules-and-checks-that-earn-their-place.md).**
   Last, because published studies say that the effect of one rule is usually too small to see.

The first and the sixth are two ends of one thing: a check comes in when a problem got past, and goes
out when it no longer stops anything. If both survive, build them as one.

**Looked at the same day and not written:**

- *Rehearse undo before a night of agents.* Testing that our own undo works is our job, not the
  person's. What Atlas cannot put back, such as a message sent, a rehearsal on a copy cannot show
  ([talk](https://ai.engineer/code/2026/talks/online-undo-button), 11 Nov 2026).
- *Two notes disagree.* Organization already shows accounts that differ, side by side
  (`docs/features/deliverables.md`). If the code map needs it, extend that.
- *Shade the parts of the map you no longer know.* Only 1.8% of the files changed here are on the map
  (`docs/specs/2026-11-27-when-people-cannot-keep-up.md`), so nearly every change would leave it
  unshaded and look safe. Look again when the map covers most changes. The worry is real: in one
  study agents made 54 students faster and left them understanding less
  ([July 2026](https://arxiv.org/abs/2607.26375); abstract).

### Four ideas for Git, 2026-12-22

The owner asked what experts do by typing and most people do not know exists. One planner's order, by the
same rule, and by what each gives back against its cost:

1. **[Find lost work](find-lost-work.md).** Sorting left 22 rows of 551 here. It only reads, and adds
   one branch on a press. The owner saw six and had lost sight of one. Next: the other sixteen.
2. **[Since when is this broken?](since-when-is-this-broken.md)** The most special of the four, and the
   largest. Next, at the same time as the first: ten past problems and one pasted paragraph, a day.
3. **[Take a secret out before pushing](take-a-secret-out-before-pushing.md).** The worst harm, but partly
   stopped already. Next: count by file name.
4. **[One pile into sensible commits](one-pile-into-sensible-commits.md).** Another program has it, and our
   map names too few files to do it better.

Looked at and not written: *how this feature came to be*, a concept's own history. The Ontology tab
already shows the commits of a concept's document, and with 4% of changed code files on the map the story
would leave out most of what happened. Look again when the map covers more.

### One more, 2026-12-22

**[A local model without a terminal](a-local-model-without-a-terminal.md)**, for people without a coding agent. It
stands apart because it serves someone other than Atlas's core person, so it comes after the first two ideas
for Git. Next: 30 questions to the model that fits a 16 GB computer, an evening.

### One more, 2026-12-24

**[Many agents at once](many-agents-at-once.md)**: is it merged, and what does it wait for? It goes before
everything above, because the owner meets it many times a day and the next step can end it: three days of
counting the questions, then three days with a script that prints the list. It takes nothing from *Build the same
thing once*, which keeps the repeated builds. *Find lost work* looks for pieces everybody forgot; this one
follows those somebody is waiting for.

**[Look after CI](look-after-ci.md)** continues it for the checks on GitHub. Next: put one rule into our own
workflows by hand and close a test pull request, an hour. If GitHub then stops the unneeded runs by itself, Atlas
only has to propose the rule.

### One more, 2026-12-27

**[Ask an agent by voice](ask-an-agent-by-voice.md)** is wanted by the owner and waits on purpose. It is taken up once
the on/off control of the Mac hand is in main, because its microphone sits there. Next then: thirty spoken requests, an hour.
