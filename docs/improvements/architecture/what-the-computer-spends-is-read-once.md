---
title: "What this computer spends is read once and kept when you change repository"
doc_type: improvement
status: current
area: desktop
date: 2026-12-24
result: "not timed; two questions at once are both answered, and the CPU figure stays when the repository changes"
---

# What this computer spends is read once and kept when you change repository

## The problem

Monitor shows processor time, memory, graphics and open ports for each agent. Four faults came from one
cause: the reader worked for one question and one repository at a time.

- Of two questions at the same moment, the second got nothing.
- A processor figure needs two readings. Choosing another repository threw the first away, and the
  figure was gone for about five seconds.
- A graphics read that hung held back all the other figures.
- The programs were listed once more, beside the list that already existed.

## What we did

The readings have one owner, beside [the list of programs](the-programs-of-a-computer-are-listed-once.md).
It reads for the whole computer and knows no repository. Each question adds what it knows about its own.
A reading is shared for four seconds, and exists only while the person has it switched on.

## What it saved

Not timed. Tests hold each of the four faults: two questions are both answered, another repository's
first figure is there, a hung graphics read leaves the rest fresh, and one look lists once.

## What we compared it with

Keeping one reader for each repository. It would list everything again for each, and the figures are of
the computer, not of a repository.

## What it can miss, and when to go back

The review found that a wait for the list, inside the reading, stretched the time a figure was worked out
over. The wait now ends before the reading begins.

One older sentence was untrue: when Atlas asked a server to stop and could not look afterwards, it said
the port was still in use. It now says that it could not check.

"Off" may wait up to four seconds for a read that hangs; only a scripted hang was tried. Linux and Windows
have no such figures.

## Where the idea came from

Our own reading of the code, written down as faults in the S05 spec.

## Commits or pull requests

Pull request #5056, which contains the closed #5032 and was not merged when this was written:
`7a55f23460`, `4607b3de7c`, `d00716c42d`, `973600a866`. Slice S05d.
