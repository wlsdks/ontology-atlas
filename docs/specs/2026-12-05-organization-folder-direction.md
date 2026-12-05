---
title: What a deployed engineer needs from an organization folder, and the order it is built in
doc_type: spec
status: draft
area: product
date: 2026-12-05
decisions: [4a783c06]
---

# What a deployed engineer needs, and the order it is built in

## One-minute summary

The owner will work as a forward deployed engineer who has to change a customer's
organization, alone or with a team, and asked whether the organization folder really helps,
whether its complexity is being resolved by design and by function, and what its
automations should be. A second, wider public reading (first-person posts, community
threads, talks, studies; 2026-12-05) says the folder answers about half of what
practitioners say they need, and misses the two with the strongest evidence.

What the reading supports, in order of evidence:

| What practitioners say they need | Evidence | The folder today | Missing |
|---|---|---|---|
| Learn how the work and the data really behave; most of it is unwritten and one word means different things in different teams | strong, first-person | units, seats, systems, work, decisions as a web | **order** (the flow), terms that drift |
| Scope the work and refuse one-off builds | strong | commitments, a scope draft | a ledger of requests: accepted, refused, sent to the product team |
| Get what was learned back to the product team; named as the thing that most often does not happen | strong | a field-note draft | workarounds that recur, gathered |
| Define "done" by evaluation | strong, first-person | measures on goals | **an evaluation set** for the AI work: cases, pass or fail, the reason |
| Win data and system access early | moderate | who grants access, past-due promises | one view of access per system |
| A named owner; accountable without authority | moderate | who decides, who wants, who opposes | nothing new: the Map's way answers it |
| Write it down daily | moderate | a one-sentence note | capture with no filing |
| Adoption and handover | thin | the folder is Markdown | a handover draft |

Three findings change the plan:

1. **A graph is not a first screen.** No source shows a graph bringing a person back each
   day; what does is a page of what changed and what is owed, with the graph as the view
   around one chosen record. Records kept "for later" (stakeholder maps, decision logs)
   are abandoned; the ones kept alive are those another person reads on a fixed day: the
   weekly note to the customer, the notes sent after a session, the handover.
2. **Nouns and verbs.** A former practitioner describes mapping each customer's "nouns and
   verbs". The folder holds the nouns and has no word for the verbs; the owner said the
   same from use: the ontology alone must make the flow understood.
3. **Preparing for a meeting** has again no first-person evidence as a need. Before a
   meeting stays, and nothing new is built on it.

## The order

1. **Flow** (`2026-12-05-organization-flow`): the shape learns order, and a tab draws one
   process left to right with the written path and the seen path together.
2. **The Map's stage**: the Map loses its page header and takes the codebase map's stage
   (a full-bleed canvas, floating tools, a list with search, units in their own light with
   a caption), then Find and the way (`2026-12-05-organization-map-questions`).
3. **How sure and what might break** (below), then **Today**, the first tab of an organization folder: what arrived since last time (and,
   in a folder shared through Git, who recorded it), promises due, places where accounts
   differ, questions to ask, drafts waiting; and one field that takes anything typed and
   lets the agent file it. Automations report here.
4. **Evaluation** and the **request ledger**, each its own plan after a mock.
5. **A folder shared through Git** works well: what a pull brought, two people's lines
   kept when they add to one document, notes that stay on one machine, who recorded a
   claim.

## How sure, and what might break

The owner asked that the folder show how far a piece of information can be trusted, and
where the risk is. The folder already holds the ingredients on every claim (seen, written
or said; who said it; the day; a quote the judge found in its source); nothing reads them
together.

**How sure.** Not a number: a percentage cannot say why. The long-standing public practices
are a few steps with stated reasons: intelligence reporting grades the source and the
information separately (the NATO "Admiralty" grading), medicine grades the certainty of
evidence in four steps and writes why it was lowered (GRADE; Guyatt et al., BMJ 2008), and
a newsroom asks for two independent sources. For each standing answer Rust computes one
step and its reasons:

| Step | When | The reason shown |
|---|---|---|
| Firm | seen, or two or more independent accounts agree (different speakers, or a document and a person), and recent | which accounts, the newest day |
| Stated | one document, or one person speaking of their own seat or unit | the one account, its day |
| Thin | one person speaking of someone else's ground, or nothing confirming it within the window | the one account, how old |
| Accounts differ | two standing answers where there is one at a time | both answers, each with its account |

The window is one figure at first (60 days), an `assumption` to be judged in the owner's
use. The step is a small three-part mark with the reason beside it in the panel; on the Map
and on Flow a thin answer is drawn fainter and a firm one at full ink, with no new hue. A
report line resting on a thin answer is flagged. **I checked this** on an answer takes how
(saw it, or was told by a seat) and one sentence, and writes one more claim by hand, so
the step rises because another account stands, and Undo takes it back.

**What might break.** A risk list kept by hand goes stale within weeks (the practitioner
accounts of RAID logs). Here risk is computed from where weak, blocked or opposed things
sit on what the work rests on, and never typed:

- **Blocked**: a past-due or unanswered promise about a system or step the work to change
  uses.
- **Opposed**: a goal another seat opposes, or two goals that pull against each other.
- **One seat**: a decision or a grant of access that rests on a single seat.
- **Thin and load-bearing**: an answer many documents rest on that is thin.
- **Differing or not known on the path**: who decides a decision the work needs.

Each carries its reasons and the next move (whom to ask, a follow-up draft), ranked on
Today; on the Map and on Flow the place gathers light in the signal hues that exist. No
opinion about a person is computed or written; a worry of the engineer's own is an open
question, as now.

## Automations in an organization folder

Today an organization folder is offered the codebase blocks. Its own:

| When | Do | Then |
|---|---|---|
| A new source lands in `sources/` | Read it and propose records; draft the notes to send after the session | Put it on Today for review |
| A promise passes its due day | Draft the follow-up that asks for a real date | Save a draft under Deliverables |
| Each week on a chosen day | The weekly note as what changed since the last one | Save a draft under Deliverables |
| Accounts newly differ, or a fact has gone unconfirmed for weeks (gathered weekly) | Gather the questions to ask, by whom to ask | Put it on Today |
| A workaround recurs | Draft a note for the product team | Save a draft under Deliverables |

Rules, each from a documented failure of automatic briefs and digests:

- It never sends anything; a draft waits for the person.
- It stays silent when nothing changed, and never repeats a reminder whose record has not
  moved (repeated alerts are the ones ignored).
- It never closes, ages out or rules on a record by itself.
- Every line cites a claim whose quote the judge has found in its source; a line without
  one is left out and counted.
- A run says what changed since the last run, not the state of everything.

## An assistant for the engagement

The owner asked whether Atlas could hold a bot made only for this work, in the manner of
the open-source personal agent bots. Most of one exists in parts: the conversation with
the person's own coding agent, the automations above, the folder as its memory, and
Deliverables as its outbox. What would make it one thing:

- **One standing conversation per folder** that starts from the folder's state, not from
  an empty box, and whose memory is the folder itself (no second store).
- **It speaks first, on Today**: what an automation found is said there once.
- **Playbooks as files.** What it knows how to do (notes after a session, the weekly note,
  a follow-up, a scope refusal, a note for the product team) is Markdown in the folder
  that the person can read, edit and see in a Git diff; Atlas runs no plugin code.
- **Its limits are the automations' rules**: drafts only, silent when nothing changed,
  quotes checked, nothing closed by itself.

Two things are decisions before they are work, and neither is taken here: running while
the app is closed (a background process the person switches on), and reaching it from a
messenger or a phone. The second sends a customer's internal facts through a third
party's service; it could only be an opt-in the screen spells out and the local log
records, and never a channel to the customer. The first version lives inside the app.

The plan is `2026-12-05-engagement-assistant`: playbooks, the look-around, the limits
enforced where a tool is called, and where a turn runs (this computer only, the person's
own key, or their coding agent), which the owner asked for so that a customer's material
need not leave the machine.

## A folder shared through Git

A team that clones one folder and keeps pulling is using it together; no server, no login,
and no rule of the product changes. What a shared folder needs from Atlas: Today and the
Map's "new since" read what a pull brought and who recorded it; the claims of a document
and the read log merge by keeping both sides' lines; "My reading" and notes marked private
stay out of what is committed; who can read the folder is whoever can read the repository,
and Atlas says so where a folder is first shared. Each is planned in step 5.

## What is not built on this evidence

A meeting-preparation feature beyond what exists; a decision log as its own tab (decisions
are captured in what the person already sends); a stakeholder chart to be kept complete;
anything that sends mail or messages.

## Sources

The readings behind this plan (three reports, 2026-12-05) name each source with its year
and link in the pull request that adds this file. The ones this plan leans on most: a
first-person talk by a former deployed engineer on field practice (2025); a field guide by
a practitioner with thirty clients on evaluation by error analysis (2025); a newsletter's
interviews with deployed teams at several companies (2025, 2026); RAND RR-A2680-1 on why AI
projects fail (2024, 65 interviews); a forum thread of users of a note tool on its graph
view (2023 to 2024); Ancker et al. on repeated alerts (2017); Liu, Zhang and Liang on
unsupported sentences in cited answers (2023).

## What was not read

Community threads on two large forums were closed to automated reading; one widely cited
study was seen only through coverage. A two-week diary of the owner's own first engagement
is the evidence that outranks all of this.

## Revisions

- 2026-12-05: first draft, from the owner's questions that day and three public readings;
  the owner then asked for trust and risk to be shown, added as "How sure, and what might
  break". The owner asked about a bot for this work: "An assistant for the engagement".
