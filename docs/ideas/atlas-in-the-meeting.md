---
title: Atlas in the meeting
doc_type: idea
status: draft
area: agents
date: 2026-12-19
description: "When a meeting asks something about the project, the person gets the answer and its evidence in seconds, and Atlas says when it does not know."
---

# Atlas in the meeting

**In one minute.** The owner's idea: an Atlas bot takes part in a meeting and answers from what Atlas has
analysed. The wish is good; a speaking participant is the wrong first step. We tried ten questions: the map
alone answered three well and one wrongly. So begin with a quiet answer that only the person sees, asked in
their own voice, with nobody else recorded.

## Person and moment

Someone who builds with agents sits in a meeting, and a colleague asks "what breaks if we change this?" or
"why is it this way?". Agents wrote much of it, so the person is not sure. They say "I will check", and the
decision waits or is made on a guess. Nobody was observed; how often it happens is not known.

## Problem

The answer often exists, but in a concept, a decision record or the Git history, and nobody can search three
places while others wait. The thing to beat is what people do today: ask a coding agent in another window,
or promise to come back.

**Which questions can Atlas answer today?** Ten, written before looking, asked of this repository's own map
with the Atlas tools, then looked up by hand in our decisions, documents and Git:

| Question | The map alone | With the other records |
|---|---|---|
| What breaks if we change the part that reads a note's header? | Partly: it names 4 users, and 21 other parts of the code use the one that holds it | Partly |
| Why has the app no server? | No reason given | Yes |
| Who decided that an agent may write without asking? | **Wrong:** it says every write waits for approval | Yes: the owner, 29 November, and why |
| Is search by meaning finished? | Yes, and what was never tried | Yes |
| How does Atlas notice that a note no longer fits the code? | Yes | Yes |
| What leaves the computer when I ask the agent? | No | Yes |
| Can we remove the Jev check? Who uses it? | Yes | Yes |
| How long would Windows support take? | No | No; "I do not know" is the right answer |
| Why is the map drawn the way it is? | No | Yes: a measurement in September |
| What changed on the map last week? | Only which notes | Yes |

The map alone: 3 good, 1 partly, 5 nothing, 1 wrong. With the rest: 8 good, 1 partly, 1 nothing. One planner
judged this and found the second column by hand; our search for decisions returned nothing for two of
three everyday phrases. Atlas marks none of its 85 concepts here as confirmed.

## Idea

Three steps. Each is worth having alone, and must earn the next.

1. **Ask quietly.** The person holds a key and repeats the question in their own words. Only their microphone
   is open, only while the key is down. A small window shows one or two sentences, where they come from and
   how old that is. It works in any meeting program and in a room.
2. **Say it for me.** The person has read the answer and presses; Atlas reads it aloud.
3. **A participant that answers when called.** Not recommended now.

The lead's first view began with Atlas listening beside the person. That is the costly half: it records
people who did not choose it, and it must guess which sentence is a question. Repeating the question removes
both, and takes a few seconds.

**What we have.** *Before a meeting* in the Organization folder
(`docs/specs/2026-12-04-organization-before-a-meeting.md`) says what to ask the people in the room. This is
the other half: what they may ask you. A cheaper cousin needs no voice: the evening before, Atlas lists ten
questions the changed parts may raise, with answers.

**"I do not know"** is the answer when no source can be named and for estimates or opinions about people.
When the code changed after the note, or two sources differ, the window says that first. A wrong sentence on
a screen costs a glance. Said aloud, the room believes it, may decide on it within a minute, and nothing
takes it back. So nothing is spoken that the person has not read.

**Can it be built?** Steps 1 and 2 yes, on a Mac first; step 3 only against our own rules. Details and
sources: [the research file](../research/2026-12-19-hearing-and-speaking-in-a-meeting.md).

- A Mac wrote down 8 of 10 Korean test questions exactly, offline, in 0.1 to 0.3 seconds. Both faults were
  names of parts of our own project, which are the words that matter most. Real voices will do worse.
- A Windows computer needs a free program for hearing (MIT); we did not try it.
- To join as a participant, Teams and Zoom need a server, Google closes that door on 15 January 2027, and
  a paid service that joins all three hears everything.
- Writing the answer is the slow part, and not measured.

**Our rules.** Sound stays on the computer and is deleted once written down. If the person's Claude Code or
Codex writes the answer, the question and what it reads go to that company, which the window says before the
first use; our log does not cover that. Step 3 needs a server, which the free part of Atlas never has, and
the notice to and the yes of everyone heard. The law on recording differs by place: a lawyer looks first.

## What is new

- **Google Meet** already answers one person privately during a meeting, in Korean too, from the captions,
  their Google files and the web. That is our step 1 for documents, and the best reason to doubt this idea.
- **Teams** answers in the meeting's chat, from the meeting and the web. **Otter** announced a voice agent
  that answers from a company's past meetings.

As far as their pages say, none answers from a project's code, decisions and history, or says how old the
evidence is. That would be ours. Hearing and speaking would not.

## What would prove it wrong

1. **The questions do not come.** In five real meetings the owner makes a pencil mark at each question about
   the project. Fewer than five marks: stop. It costs nothing, so it comes first.
2. **The answers are not good enough.** Two of us record three made-up meetings in Korean with 30 questions:
   17 with an answer in our records, 5 where the map is out of date, 8 with none. A script, no app, hands each
   to an agent with the Atlas tools, the decisions and Git. Stop unless all hold: 16 of the 22 that have an
   answer are right and name their source; at most 1 wrong answer in all 30; 7 of the 8 without one get "I do
   not know"; half come within 10 seconds and nine in ten within 20.
3. **The easy way is as good.** The same questions typed to a coding agent in the repository. If that is as
   right and at most 5 seconds slower, a page of advice is enough.

Also drop it if step 1 is in use and people still say "I will check". Never go to step 3 while one answer in
20 is wrong.

**The planner's opinion.** Make the pencil marks now. The missing piece is not a voice: it is answering from
the map, the decisions and Git together, and knowing when the map is old. That would help every conversation
in Atlas, with or without a meeting.
