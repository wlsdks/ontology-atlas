---
title: Since when is this broken?
doc_type: idea
status: draft
area: git
date: 2026-12-22
description: "The person says what is wrong; Atlas has older versions tried in a folder apart and names the one change that broke it."
---

# Since when is this broken?

**Rank: second of four, and the most special. Rough size: large. The test that could end it costs a
day, so start the test now.**

## Person and moment

Someone who hands work to agents opens their product and sees that something which used to work does
not. Dozens of changes went in since they last looked. They want to know which one did it, before they
ask for a repair, because a repair without the cause often hides it.

Nobody was observed in this moment. The nearest evidence is our own count of 95 problems
([where a problem should have been stopped](where-a-problem-should-have-stopped.md), now
[a spec](../specs/2026-12-19-fixed-later.md)): they stayed in `main` for 17 days at the median, so many
changes stand between the cause and the person who meets it.

## Problem

Git has the answer and few people know it: pick the version in the middle, try it, drop the half that
cannot hold the cause, and repeat. `git bisect run` does this alone when it is given a command that
fails ([Git's page](https://git-scm.com/docs/git-bisect), read 2026-12-22).

**Today** people read recent commits and guess, ask an agent "what broke this?", which also guesses
from the text, or go back to an old version by hand. An expert types the command, after an hour of
making it fit old versions.

**The numbers here.** 7,709 commits reached `main` in 30 days, which would be about 13 tries. But
`main` itself took 646 steps, one for each merged change. Searching only those takes about 10 tries, and
each of them was meant to work, which single commits inside a branch were not. The answer is then *one
merged change*, which is what a person can act on. Moving between versions takes 2 seconds here
(measured in a copy); all the rest is building and checking.

## Idea

The person types what is wrong, or points at a failing check. An agent turns the sentence into one
command. **Before any search**, the command must fail on today's version and pass on an older one, and
the person sees both and agrees that this is what they meant. Then the search runs in a folder of its
own. It never touches the open folder. The screen says which try it is on and what is left, and can be
stopped.

The answer is one change: its title, who made it, when, its files, and the concept on the map if it
touched one. Then two presses: *Open it* and *Ask an agent to fix it*, which passes the change and the
command along.

**The hard points, and an answer to each**

| Point | Answer |
|---|---|
| An old version does not build | It is skipped, never counted as broken. If the skipped ones stand next to the cause, the answer is "one of these three", said so |
| Dependencies differ per version | Install again only when the lock file changed. Here 11 of 646 changes did that for JavaScript and 105 for Rust, so a check that needs no Rust build is far cheaper |
| Running old code | It is the person's own history, but a command still runs. One press names the command and the folder. Atlas gave up a sandbox of its own (`4b41d75f`), so it runs inside the agent's, with no network; anything beyond that asks |
| Time and load | One try at a time. After the first two, the screen says how long the rest will take, before going on |
| A check that fails by chance | The result counts only if the change fails and the one before it passes, three times each. Otherwise: "this check does not give the same answer twice" |

**The smallest version worth using:** one existing command that already fails, merged changes only, run
by an agent in its own folder; Atlas asks Git whether the named change is real and shows it. The
sentence instead of a command comes second.

**Why ours is better.** Agents make both ends possible: they write the check that people do not have,
and they adapt old versions. The map helps with *what it means*, but is thin: 4% of the code files changed
here in 30 days are cited by a concept, and 19% of the commits touch one that is. Where no concept is
known, the answer names the change and its files, and claims no meaning.

## What is new

Parts of nine open programs were searched on 2026-12-22.
[lazygit](https://github.com/jesseduffield/lazygit/tree/0e4fe54) and
[SourceGit](https://github.com/sourcegit-org/sourcegit/tree/50d7101) offer the search, and the person
judges every step. We found no automatic run in the parts we hold, but Git's own command has had one
for years, so the search is not new. New would be starting from a sentence, showing that the check means
what the person means, and an answer they can act on.

## What would prove it wrong

- **One paragraph does as well.** Take ten past problems of this repository whose fix brought a test,
  so the true cause can be traced. Give an agent that test and one paragraph: use `git bisect run` over
  merged changes, in a separate folder. If it is right in eight of ten without help, ship the paragraph
  and no feature. A pasted paragraph already ended half of that earlier
  idea. **Do this first.**
- **Too few old versions can be tried.** If more than three in ten do not build in that same test, the
  answer is too often "one of these".
- **It is slow.** If the median search takes over 30 minutes, people will ask for the fix without it.
- **The cause does not help.** Give half of the ten to an agent with the change named and half without.
  If the fixes are equally good, the answer is only curiosity.
