---
title: Take a secret out before pushing
doc_type: idea
status: draft
area: git
date: 2026-12-22
description: "A key went into a commit that is not pushed yet; Atlas takes that file out of every unpushed commit and leaves it on the computer."
---

# Take a secret out before pushing

**Rank: third of four. Rough size: medium.**

## Person and moment

An agent committed `.env` with the rest, three commits ago. The person presses Push. Either the host
refuses it, or, in a private repository without that check, it goes out.

Nobody was observed, and we did not look for a case in our own history.

## Problem

Deleting the file in a new commit does not help: the old commits still carry it. GitHub's own
instructions for a secret in an earlier commit are ten steps in a terminal, with an interactive rebase
in the middle
([its page](https://docs.github.com/en/code-security/how-tos/secure-your-secrets/work-with-leak-prevention/push-protection-on-the-command-line),
read 2026-12-22). People allow the push instead, or start again in a new folder.

It happens more with agents, as far as one vendor's figures go: 3.2% of commits made with Claude Code on
public GitHub held a secret, against 1.5% of all
([GitGuardian, 17 Mar 2026](https://blog.gitguardian.com/the-state-of-secrets-sprawl-2026/), read
2026-12-22). It sells secret scanning, does not explain how it counted, and warns against blaming the
tool.

## Idea

Before Push, Atlas looks at the names of the files in the commits that are about to leave. If one may
hold secrets, Push waits and names the file and the commits. One press, *Take it out of these commits*,
writes those commits again without it. The file stays on the computer, and Atlas offers to have Git
ignore it. Titles, authors and dates stay. The other files stay as they were.

**What the screen must say.** The old commits stay hidden in this computer's Git for some weeks. And if
any of them has already left the computer, taking the file out does not help: the key must be replaced
at the service that issued it.

**The smallest version worth using:** a whole file with a name Atlas already treats as secret, only
commits that are on no remote, in a straight line, on this branch. It refuses, with the reason, when a
merge is among them or another branch builds on them. A key pasted inside an ordinary file is **not**
found. The screen must not suggest that it was looked for.

**Why ours is better.** The map adds nothing here. The agents make it more frequent, and Atlas already
knows both facts it needs: the secret names and what is not pushed.

**Why only third.** The harm is the worst of the four, but two things already stand in front of it. Landing
1a leaves such files unticked, though not for agents that commit themselves. GitHub blocks known kinds
of keys on public repositories. And most leaked keys probably stand inside ordinary files, which the
smallest version does not see.

## What is new

[GitHub Desktop](https://github.com/desktop/desktop/tree/562197e) shows the host's refusal, with the
places, a way to allow the push and a link to instructions (source read 2026-12-22). In the parts of
nine programs we hold, we did not look for every tool that rewrites commits; special command-line tools
do it for whole histories. New would be the act itself, at the moment of the push, for commits nobody
else has yet.

## What would prove it wrong

- **It hardly happens by file name.** Count, over the owner's repositories and by name only, commits that
  added such a file. If there are none in a year, make the refusal before Push and leave the rest out.
  **Do this first.**
- **The host is enough.** If five people who met a refusal all solved it through their agent in a few
  minutes, the press saves little.
- **It gives false safety.** If two of five readers think after the press that the key is safe although
  it had been pushed before, the words have failed, and with them the idea.
