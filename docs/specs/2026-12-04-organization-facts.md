---
title: Facts, what an organization document says about its own subject
doc_type: spec
status: historical
area: product
date: 2026-12-04
decisions: [4a783c06, 629ea9ce]
---

# Facts

## One-minute summary

An organization document can say who holds, decides, owns, does, wants or promised something.
It cannot say how many claims arrive a month, that the claims system has no field for a
liability ratio, that payments go out on Tuesdays and Fridays, or that last year's payouts ran
18% over budget. Those are the facts a forward deployed engineer sizes a project by. In all
five sealed runs the reading agent found them, had nowhere to write them, and listed them in a
reply that is gone when the conversation ends.

This adds one kind of claim to every document: a **fact**, a named value about the document's
own subject, with the same basis, date, file and quote as any other claim. Two sources that
give the same fact different values are a disagreement, found by the same rule as any other.
Nothing else changes shape: the views already draw literal answers, and a fact is one.

## Person and moment

The engineer, a week in, writing the pilot's scope: "how many claims a month, how long do they
take, what can the system not record?" They read these in a transcript on day two. Today they
search the sources again, or scroll back through a conversation that may no longer be there.

## Why Atlas and not notes

A note says "about 3,500 a month". The folder says the kickoff document wrote "over 3,000" and
the claims lead said "around 3,500" a day later, each with its file and words, and shows the
two side by side. A number the engineer puts in a proposal is one they can point to.

## What already worked

- Statements with a property, a value and references (Wikidata): this folder's claims already
  are that, with a fixed list of properties. Facts open the list.
- Properties on objects, next to links between them (the ontology model the folder borrows its
  name from): the folder has the objects and the links, and eight fixed properties
  (`threshold`, `steps`, `takes`, `outcome`, `state`, `due`, `held_by`, `ended`).

## The shape

A claim with `says: fact` carries two things instead of one:

```yaml
- says: fact
  name: monthly claims received
  value: "around 3,500"
  basis: said
  by: organization/roles/claims-team-lead
  when: 2026-11-10
  source: sources/2026-11-10-claims-lead-meeting.md
  quote: "we get around 3,500 a month"
```

| key | rule |
|---|---|
| `name` | what the value is a value of, in the sources' language: 2 to 40 characters, one line. Required on a fact, refused on any other claim. |
| `value` | the value, in quotes: a number with its unit, a date, a schedule, a limit, yes or no, or a few words; at most 80 characters, one line. A fact never takes `to`. |

Control and format characters (a zero-width space, a byte-order mark, a direction override)
are removed from a name and a value before anything else is judged.

Every type may carry facts. A fact belongs on the document of the thing it is about: a volume
on the work, a missing field on the system, a headcount on the unit, a deadline on the
decision or the work it binds.

**The same fact.** Two facts on one document are the same fact when their names are equal
after trimming, joining runs of spaces, and ignoring letter case, width and Unicode form
(NFKC, then lower case). The name shown is the one written first. The request tells the writer to reuse a name already on the
document, and lists the names that exist.

**One answer at a time.** A fact has one value at a time, like `threshold` or `steps`: two
standing values of the same fact differ, a newer value from the same speaker replaces their
older word, and `since` and `until` work as they do elsewhere.

**Never expected.** No document is "not known yet" for lacking a fact.

### What a fact is for, and what it is not

Write a fact for what would change a decision about the project: a count or a volume, a
duration, a deadline, a schedule, a limit or a budget figure, a rule the work must follow, and
what a system holds or cannot hold.

Not a fact: something one of the fixed relations already says (who decides, who holds, a
threshold, the number of steps, how long the work takes, the date a commitment is due); an
opinion, a worry or a guess, or who is for or against something; something that happened
once; anything about a person. The judge cannot tell these from a fact: they are held by the
request and counted in the sealed run.

## What the views show

A fact is a literal answer and is drawn as one. Where a view shows a relation's word ("decided
by"), a fact shows its name.

| View | Facts in it |
|---|---|
| List | A document's detail lists its facts after its relations. A fact with two standing values is under accounts differ; a written value that no longer stands is under out-of-date documents. |
| Org chart | None. The chart is about who holds what. |
| Before a meeting | "They said different things" and "Could settle" take a fact that differs; "Last said" takes a fact the seat said. |
| Report | Sections 1 and 2 take a fact as any other place. The report's rules are unchanged: a spoken value is an answer, counted and dated, and the own-words rule applies to it. |

In the commands' answers a fact's `says` is `fact:` followed by its name (`fact:monthly claims
received`). Nothing else in the answers changes, which is why the four views need no new
structure.

## The request

The read request gains one step, after the step on claims, and the list of existing documents
gains each document's fact names. English, as the app sends it:

> For a count, a volume, a duration, a deadline, a schedule, a limit, a rule the work must
> follow, or something a system holds or cannot hold, write a fact on the document it is
> about: `says: fact`, a short `name` for what the value is, and the `value` in quotes. Use a
> name that document already has when it is the same thing. Only what would change a decision
> about the project. What one of the shape file's relations can say (who decides, who holds, a
> threshold, the number of steps, how long the work takes, the date a commitment is due) is
> written as that relation, never as a fact. No opinion, worry or guess, nothing about who is
> for or against something, no small talk, no one-off event, nothing about a person.

The last rule under "What not to do" keeps its sentence: what still fits nowhere goes in the
reply.

## States and copy

No new state. Copy: the word for the kind where a relation's word is needed without a name
(an accessible name, a legend): en `Fact`, the other locales in their message files. Three new
judge reasons: a fact without a name; a name on a claim that is not a fact; a fact's name or
value too long.

## Edge cases

- A fact with `to`: refused (a link is a relation, and the relations are fixed).
- A name that equals a relation's word (`threshold`) or its label on screen ("Who decides"):
  allowed; it is still a fact, and it is shown as `Fact · Who decides` so it cannot be read
  as the relation. Every other fact is shown by its bare name.
- The same name on two different documents: two facts. Sameness is per document.
- A fact on a document whose only claims are facts: the document is read as any other.
- A folder whose shape file was placed before facts existed: the judge accepts facts whatever
  the folder's copy says, and the request carries the rule in full. No released version placed
  the older file.

## Privacy

A fact's name and value are the writer's own short words, like a title, and both reach the
report. The report applies its own-words rule to each: a value or a name that holds a whole
spoken or seen quote, or is 24 characters or more and lies inside one, is withheld, and so is
a name that is a spoken claim's file name. A withheld name reads as the word for the kind.

What no rule holds: a fact that states a stance ("the finance lead on faster refunds:
against") or names a person. The stance relations are kept out of the report by rule; a fact
worded as one is kept out only by the request, which says to write no opinion, nobody's
position and nothing about a person. The sealed run counts them.

## Out of scope

- Facts about the organization as a whole with no document to sit on: the writer puts them on
  the nearest unit or work.
- Typed values (a number the app can add up, a date it can sort): a value is words.
- Facts on the org chart, and a view of all facts across documents.
- Several holders of one seat: a headcount is a fact; the names stay out.

## Slices

1. **Rules** (Rust and the shape's text): the claim, the judge, `fact:` in the four commands,
   the shape file, the shape plan, the request text and its list of names.
2. **Screen** (TypeScript): the name wherever a relation's word is drawn or copied, the three
   judge reasons, the feature document.
3. **Sealed run** (the lead): the same seven sources from an empty folder with the new request.

## Acceptance criteria

1. A fact is kept with its name and value; a fact without a name, a name on another claim, a
   fact with `to`, a name over 40 characters and a value over 80 are each set aside with their
   reason, and the neighbouring valid claim in the same document is kept.
2. Two standing values of one fact on one document are under accounts differ; the same two
   values on two documents, or under two different names, are not. Names that differ only by
   case, spacing or Unicode form are one fact.
3. A document with facts and no `decided_by` is still "not known yet" for `decided_by`, and
   no document is "not known yet" for a fact.
4. The golden files of the overview, the brief, the chart and the report change only by the
   facts added to the fixture folder.
5. On screen, a fact reads by its name in the list's detail, in a differing row, in the brief
   and in the report, on the page and in both Markdown copies; `fact:` is never shown.
6. Sealed run: of the things the fifth run listed as fitting nowhere, at least two thirds are
   written as facts; no fact is about a person, a stance, small talk or a one-off event; no
   fact says what a fixed relation says; the judge sets aside no more than one claim in
   twenty; and the monthly volume, which two sources give differently, is one fact with two
   values.
7. A fact's name that is a spoken quote or a spoken claim's file name appears nowhere in the
   report's answer.

## Risks

- **Noise.** A writer may turn every sentence into a fact. The request bounds it and criterion
  6 measures it. Falsifier: in the first real folder the engineer deletes more than a third of
  the facts.
- **The same fact under two names.** Then a disagreement is never found. The request lists
  existing names; criterion 6 checks the two planted cases.
- **A fact that should have been a relation.** A writer may write `name: approver` instead of
  `decided_by`. The request says not to; the sealed run counts it.

## Revisions

- 2026-12-04: first version.
- 2026-12-04: after the independent review and the sixth sealed run. The report applies its
  own-words rule and the spoken file names to a fact's name (a name could carry a quote into
  the report); invisible characters are removed and width is folded; a name that equals a
  relation's label is shown with the word for the kind; a value is written in quotes, because
  an unquoted `1.10` was read as `1.1`; the request names what is not a fact (what a relation
  says, opinions and positions), and Privacy says which of these no rule holds. Criterion 6
  no longer asks for average handling time as a fact: it is the `takes` relation, and the
  same speaker's later word replaces their earlier one, so nothing differs. The sixth run
  wrote 197 claims of which 47 are facts, the judge set aside none, and the monthly volume is
  one fact with two values.
- 2026-12-19: status set to historical. Built: facts are read in crates/organization-documents (answer_certainty.rs, deliverables.rs) and applied by the report.
