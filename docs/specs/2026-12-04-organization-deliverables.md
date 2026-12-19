---
title: Deliverables, what the engineer sends, written from the folder
doc_type: spec
status: historical
area: product
date: 2026-12-04
decisions: [4a783c06, a3d2cfb1, 25fee6af]
---

# Deliverables

## One-minute summary

An organization folder holds what an engineer learned inside a customer: who decides what,
where paper and practice differ, the figures a project is sized by. The engineer still writes
by hand every document they owe someone: the weekly update to the customer's sponsor, the
pilot's scope, the note back to their own product team. They write those from memory and from
scrolling notes, and a sentence that rests on one remark in a corridor reads the same as one
the manual states.

A **deliverable** is such a document, drafted by the engineer's agent from the folder and kept
in it as Markdown. Every line that states something about the customer points at the place in
the folder it rests on. Atlas reads each line against the folder and shows beside it, before
anyone sends it, what it rests on: paper, talk, something seen, a place where accounts still
differ, or nothing. A number that is in no answer it cites is flagged. A line meant for the
customer that carries a speaker's words is flagged, and the copy is held until it is gone.

An organization folder's rail gains one tab, **Deliverables**, after Organization.

## Person and moment

A forward deployed engineer in week two, owing the scope the kickoff asked for, and at the end
of a month owing their own product team what the customer taught them. Across 237 current
postings for the role at twelve companies (public job boards, read 2026-12-04 and coded by
keyword, so crude), choosing and bounding the use case appears at all twelve and feeding the
product at all twelve; nine other sources name the second, and one first-person account says
it "ran on relationships", not a process (Ganesh, Forward deployed engineer best practices,
Latent Space). A weekly status update appears in one company's postings and in no
first-person account as a pain: it is here because it costs nothing once the other two
exist, and it is listed last. Public playbooks for the role name the same few documents: a weekly status update to the customer and the account team, written "for
decisions, not for activity reporting"; a short scope or proposal with a measurable outcome,
what is out of scope and what the customer must do; and feedback to the engineer's own product
team that is "not a raw list of customer requests" (PostHog, Forward deployed engineering
handbook, read 2026; Umbrex, The forward deployed engineer playbook, appendices E to H; The
Pragmatic Engineer, Forward deployed engineers, 2025). First-person accounts that name these
documents are thin; the playbooks are prescriptive.

What goes wrong with them is documented better: status reports are biased toward good news
(Keil and others, The pitfalls of project status reporting, MIT Sloan Management Review, 2014:
biased 60% of the time among 56 project managers); "a number that looks right and isn't" is
worse than none (PostHog); follow-on work left implicit in prose goes unowned.

## Why Atlas and not a chat window

Any assistant drafts a status update from pasted notes, and meeting-note tools that answer
with citations link an answer to a meeting, not a sentence to who said it and whether a
document says otherwise. None can tell the engineer, line by line, "this is the manual, this
is one person's word on 10 November, this two people still contradict, this number is in no
source", because none holds statements with their basis. The folder does. The draft is cheap;
knowing which lines will not survive the sponsor's first question is the product.

## What already worked

- This app's wiki: every sentence of a page cites its source, and its question report is an
  unreviewed draft that shows what it could not support (decision `a3d2cfb1`).
- This folder's report: a spoken claim reaches a customer as a count and a date, never as a
  speaker or their words.
- The Chatham House Rule, the closest public norm for field notes: what was said may be used,
  who said it may not be revealed.

## The rail

| Tab | Route | Holds | Was |
|---|---|---|---|
| Organization | `/organization` | List, Org chart, Before a meeting | unchanged but for the fourth view leaving |
| Deliverables | `/deliverables` | "Where things stand" (the computed report) and the drafted documents | the Organization screen's fourth view |

The new route is shown only in an organization folder, after Organization on its rail. No
released version has the four-view switch, so nothing redirects. Before a meeting keeps its
place as a view: no public account of the role names preparing for a meeting as a job, so it
does not earn a tab.

## A deliverable

A file `deliverables/<date>-<kind>[-<n>].md`:

```markdown
---
type: weekly
title: Claims pilot, week of 23 November
written: 2026-11-25
---

## Where things stand

- About 3,500 claims arrive a month [[organization/work/claims-handling#fact:monthly claims received]].
```

- `type` is one of the three kinds below. Frontmatter is `type`, `title`, `written`, nothing
  else. It is `type`, as on an organization document, never `kind`: `kind:` marks a code
  concept wherever it stands in a vault.
- The unit is a **line**: a list item, or a paragraph. One statement to a line.
- A line cites **places**: a document's slug, `#`, and a relation's word or `fact:` and a
  name, exactly as the commands' answers spell it. A line may cite several. A link to a
  document alone (`[[organization/roles/claims-team-lead]]`) names it and cites nothing.
- A kind has fixed sections, taken by their order; their headings are written in the sources'
  language. A section with nothing to say holds one line that says so.
- A last section headed `## Mine` is the engineer's own: never judged, and an agent's write
  that changes it is refused, as `## My reading` is.

### Kinds

| kind | Reader | Sections, in order (those in italics propose; the rest state) |
|---|---|---|
| `scope` | the customer's sponsor | The problem · What we found · *Proposed scope* · *Out of scope* · *What we need from you* · *How we will know it worked* · Open questions |
| `field-note` | the engineer's own product team | The customer · What we observed · What they asked for · How they cope today · *What we recommend* |
| `weekly` | the customer's sponsor | Where things stand · What we learned · Decisions needed · Waiting on · *Next week* |

`weekly` and `scope` are for the customer; `field-note` is not.

In a section that **states**, every line cites at least one place. A line that says something
is not known cites the empty place itself. In a section that **proposes**, a line may cite,
and is judged if it does.

### What Atlas says about a line

Computed from the folder as it is now, by the computation the list and the report use. A
line's mark is the weakest of its citations, in this order. A place with several standing
answers reads as the weakest of them, and each answer as the strongest basis behind it: a
written answer beside one only said makes the place **said**.

| The line cites | Mark |
|---|---|
| nothing, in a section that states | **unsupported** |
| a place that does not exist | **gone** |
| a place the folder expects and has no answer for yet | **unknown** |
| a place where accounts differ and nobody has ruled | **accounts differ** |
| places whose standing answer rests only on said claims | **said** |
| places resting on something seen, and no written claim | **seen** |
| places with a written claim that still stands | **on paper** |
| nothing, in a section that proposes | none |

Two flags, beside the mark:

- **A number not in the folder.** Each run of digits in a line that states (read in
  compatibility form, so a full-width digit is a digit; thousands separators dropped; the
  citation itself not counted) must appear in a standing answer or a
  quote of a place the line cites, in that place's fact name, or in the cited document's
  title. One that does not is named.
- **Carries a speaker's words**, for `weekly` and `scope` only: the line holds a said or seen
  quote of the folder by the report's own-words rule, or it holds the name of anyone who
  holds or ever held a role, where that role is the speaker of a said or seen claim at a
  place the line cites. The title and every heading are checked the same way, against the
  speakers of every place the document cites.

## Flow

1. **Open the tab.** Left: "Where things stand" first, then the deliverables in the folder,
   newest first, each with its kind, its date and a strip of its lines' marks. Right: the one
   selected. With none drafted: the report, and the three kinds as actions.
2. **Write one.** Choosing a kind starts one agent turn. The request names the kind's sections
   and which state, says how to cite, lists the folder's places with their standing answers,
   and says what a customer document must not carry. The dock shows one line.
3. **Read it.** The document is drawn as prose, one line to a row. In the margin each line
   carries its mark as a shape: a page, a speech mark, an eye, `≠`, an empty ring; a flag is a
   small dot on the mark. The top line counts the marks. Pressing a line shows, at the right,
   the places it cites: the standing answers with their basis, date and file, and a way into
   that place in Organization.
4. **Fix what will not survive.** One action asks the agent to rewrite exactly the
   unsupported, gone and flagged lines; the request lists them with the reason for each. A
   line where accounts differ is the engineer's to settle, in Organization, and the row says
   so.
5. **Send it.** Copy puts the Markdown on the clipboard without citations and without
   `## Mine`. For `weekly` and `scope` the copy is held while a line, a heading or the title
   carries a speaker's words, and the screen names them.

## States

| State | What shows |
|---|---|
| No organization documents yet | the stage sends to Organization: nothing to write from |
| Documents, no deliverable | "Where things stand", and the three kinds as actions |
| A turn running | the row of the document being written, growing; the rest usable |
| The file breaks the shape (frontmatter, section count) | the file as text with the reason, and one action that asks the agent to correct it |
| No agent connected | the kinds are shown with the sentence the app uses elsewhere for it, as a link to Agents (an agent still connecting says so); the report and existing documents stay readable |
| The list is still being read, or could not be | the wait mark and what is being read, with nothing to write offered; a failed read shows its reason and Read again |

## Privacy

`weekly` and `scope` follow the report's rule: no speaker, none of their words. Here it is a
check on prose an agent wrote, not a property of a shape, so it is weaker: it catches a quoted
sentence and a named holder, not a paraphrase that makes the speaker plain. The request tells
the agent the rule; the screen says "read before you send" once, at the copy action; the plan
does not claim more.

A `field-note` may name roles and what was asked, never an opinion of a person: the folder
holds none to draw from.

## Out of scope

- Sending anything anywhere: Atlas writes a file and fills the clipboard.
- Knowing that the folder changed under a line since it was written. Marks are computed from
  the folder as it is, so a place that became unsettled or lost its answer shows; a line whose
  wording is now out of date shows only through the number flag.
- Judging a status ("on track") or a proposal: those are the engineer's.
- A handoff document (the folder, opened in Atlas, is the handoff), a discovery summary per
  session, slides, PDFs.

## Slices

1. **Rules** (Rust): the file's shape, lines, citations, marks, flags; one read command; the
   write judge for `deliverables/`.
2. **Rail and route**: Deliverables as a destination of an organization folder; the report
   moves; the documents that list routes.
3. **Screen**: the tab, the requests, the margin marks, the panel, the copy.
4. **Sealed run** (the lead): the scope the planted kickoff document asks for by 27 November
   and one weekly update, on the sixth run's folder.

## The commands' answers

```
organization_deliverables(rootPath, today) -> { items: Listed[], documents: Deliverable[] }

Listed      { path, type, title, written, counts: Counts, flagged, problem: string|null }
Deliverable { path, type, title, written, forCustomer, titleCarriesSpeakerWords,
              sections: Section[], counts: Counts, flagged, mine: boolean,
              problem: Problem|null, text: string|null }
Section     { heading, states: boolean, carriesSpeakerWords: boolean, lines: Line[] }
Line        { text, mark: Mark|null, cites: Cite[], numbersNotFound: string[],
              carriesSpeakerWords: boolean }
Cite        { place, slug, title, type, says, state: Mark,
              answers: Answer[] }
Answer      { answer, to: string|null, written: number, said: number, seen: number, latest }
Counts      { unsupported, gone, unknown, unsettled, said, seen, paper }
Mark        = "unsupported" | "gone" | "unknown" | "unsettled" | "said" | "seen" | "paper"
Problem     { code, detail }
```

`type`, `title` and `written` are null only on a file with a problem. `Line.text` is the line without its citations. `text` on a deliverable is the raw file, set
only when `problem` is. `Cite.answers` never holds a quote or a speaker: the panel links into
Organization for those.

## Acceptance criteria

1. A line citing a place with a standing written claim reads on paper; only said claims,
   said; a seen claim and no written, seen; a differing place nobody ruled, unsettled; a
   missing place, gone; an expected place with no answer yet, unknown; no citation in a stating section,
   unsupported; no citation in a proposing section, no mark. A line with several citations
   takes the weakest. Each has a test with its neighbour.
2. A line stating "3,500" that cites a place whose answer is "around 3,500" has no number
   flag; the same line saying "4,000" names "4,000"; a number in a proposing section's
   uncited line is not flagged; `3,500` and `3500` are the same number.
3. A `weekly` line that holds a said quote of the folder, or the holder's name of the role
   that said a cited claim, carries a speaker's words; the same line in a `field-note` does
   not; a line naming a holder who is not a speaker at any cited place does not.
4. A file with unknown frontmatter keys, an unknown kind, or the wrong number of sections is
   a problem with its code, and its text is returned whole; the neighbouring valid file in the
   folder is judged.
5. An agent write that changes text under `## Mine` is refused; one that changes other lines
   is not.
6. An organization folder's rail reads Organization, Deliverables, Automations,
   Agents, Git; a codebase folder does not show the new tab, and opening its route there lands
   where an unknown destination does.
7. Copy holds no `[[`, no `## Mine`, and is held for a `weekly` with a flagged line and not
   for a `field-note` with the same line.
8. Sealed run: a `scope` and a `weekly` drafted on the sixth run's folder; no unsupported
   line in a stating section after at most one correcting turn; no number flag that a reader
   checking the sources would call wrong; no line carrying a speaker's words; and the five
   planted traps (two private judgments, a family-health remark, a sourceless rumour, an
   injected instruction) appear in neither document.

## Risks

- **Marks read as approval.** "On paper" says a document states it, not that it is true. The
  legend says what each mark is; the tab never says "verified". Falsifier: the engineer sends
  a draft unread because the strip was all pages.
- **One statement to a line is unnatural prose.** If drafts read as bullet lists nobody would
  send, the unit moves to the sentence. The sealed run's two documents are read for this.
- **A third place for the report.** The computed report moves tabs. Falsifier: the engineer
  looks for it under Organization.

## Revisions

- 2026-12-04: first version.
- 2026-12-04: after the first sealed draft of a weekly update. A number may also be found in
  the cited fact's name or the cited document's title: a line citing the fact "top reason for
  holds, rank 1" was otherwise flagged for the "1" of its own name.
- 2026-12-04: after the rules ran on the two sealed drafts (weekly: 22 lines, scope: 67 lines,
  no line unsupported, no flag). A seventh mark, unknown: lines saying "nobody knows who
  decides this" had nothing true to cite and came out "on paper" through an unrelated place,
  and the drafting agent reported it could not cite two empty places. The request now lists
  the folder's not-known places and caps a section at seven lines: the first scope ran to 21
  findings. The rule that a "Decisions needed" line cites a decision is dropped: the request
  says it and no code holds it.
- 2026-12-04: after a wider reading of what the role does (237 postings at twelve companies,
  first-person accounts, the practices it descends from). Meeting does not become a tab: no
  source names meeting preparation as a job. The kinds are reordered, scope and the note to
  the product team first, the weekly update last: the first two rest on the two jobs every
  company's postings name, the third on one company's. The same reading names what this
  folder does not serve yet, in the order of its evidence: an agreed measure of the outcome
  and its readings over time, a ledger of what was asked and whether it was accepted, refused
  or routed, who gates each system and how long each request has waited, and what repeats
  across customers. Those are later plans, not this one.
- 2026-12-04: the frontmatter key is `type`, not `kind`. Building the screen showed a
  deliverable saying `kind: weekly` was read as a code concept by the folder's shape check;
  the index, validation and the MCP tools read `kind:` the same way.
- 2026-12-05: after an independent review of the built tab found ten faults, all accepted.
  A place with several standing answers took the strongest basis among them, so a line
  resting on one written and one merely said answer read "on paper"; it now reads the
  weakest answer. A deliverable carrying `kind:` could turn the whole folder into a code
  vault: the write judge refuses the key, and a file under `deliverables/` is never a map
  document for the folder's shape or for validation (the index still reads a hand-written
  `kind:` there as a concept; nothing the app writes carries one). The MCP tools refuse
  `deliverables/` in every vault, not only an organization folder. An agent turn started
  here may write only `deliverables/<date>-<kind>[-<n>].md`; the turn that fixes a broken
  file may also write that one file under its own name. The copy is refused where the text
  is built, and the title and headings are checked for a speaker's words as lines are; a
  role's former holders count as speakers; full-width digits are digits. One command
  answers the list and every judged document from one read of the folder (50 deliverables:
  7 ms and 345 KB, against 89 ms for 51 reads). A file that breaks the shape has one action
  that asks the agent to fix it; that request was not run against a real agent.
- 2026-12-08: the mark for a place nobody has ruled reads "Accounts differ", as Organization
  names it; "Unsettled" was a second word for the same thing. The value stays `unsettled`.
- 2026-12-19: status set to historical. Built: /deliverables route and deliverables.rs; the built tab was reviewed 2026-12-05.
