---
title: Report, the organization folder's findings for the customer
doc_type: spec
status: draft
area: product
date: 2026-12-04
decisions: [4a783c06]
---

# Report

## One-minute summary

The organization folder reads what a forward deployed engineer was told and shown, and gives
three views for the engineer's own use: the list, the org chart and the brief before a meeting.
This adds the fourth, the only one made for someone else: a report of what was found, for the
customer's sponsor.

The page is the report itself, as it will read when pasted into a document: where paper and
practice differ, where there is more than one answer, what nobody holds, which goals pull
against each other, what is still not known, and which promises are past due. One rule makes it
safe to hand over: **the report never says who said something, and never repeats what was
said.** A spoken account is counted and dated; only the customer's own written documents are
quoted. A script writes the page; no agent does, and nothing leaves the computer until the
person copies it.

## Person and moment

The same engineer, on the Friday of the second week, who owes the sponsor a page on what they
found. Today they write it from memory, cannot show the evidence, and re-read every sentence
asking "does this give away who told me?". People spoke to them because they would not be
named. The cost of one wrong sentence is that nobody in that building speaks freely again.

## Why Atlas and not a document editor

Every finding is already a claim with its basis, date and file, so the page can show the
evidence without the engineer assembling it. And only the folder knows which lines came from a
document and which from a person, so only it can leave the second kind out by rule instead of
by care.

## Why a script and not an agent

The page is given to a customer under the engineer's name. A sentence nobody said must be
impossible, and a withheld speaker must be withheld every time, not most times. Both are
properties of a rule and not of a model. The agent's work was done when it read the sources.

## What the report holds

In this order. A section with nothing in it is not shown.

1. **Where paper and practice differ.** One line per document and relation, paper on the left,
   practice on the right. It holds:
   - every place the list calls an out-of-date document (the written answer no longer stands);
   - every place where accounts differ and at least one standing answer rests on a written
     claim while another rests only on spoken or seen claims.
2. **Where there is more than one answer.** Every other place where accounts differ (two
   documents that contradict each other, or people who say different things), the answers side
   by side.
3. **Held by no one.** Decisions, systems and work with no standing holder, as the org chart's
   tray lists them.
4. **Goals that pull against each other.** Each pulling pair once, with the units and seats
   that want each side, firsthand stances only.
5. **Not known yet.** A relation a document should answer and nobody has: the document and the
   relation, nothing else.
6. **Promises past due.** The promise, the seat that made it, the due date and the days late.

Above the first section, one line says what the report rests on: how many sources are cited,
how many claims, and the first and last date of those claims.

### What a line shows as evidence

| The claim's basis | Shown |
|---|---|
| written | the date, the file's name and the quote |
| said | "said", how many times, and the latest date |
| seen | "seen", how many times, and the latest date |

An answer with more than three written claims shows the newest three and a count of the rest.

### What is never in the report

- **Who said it.** No speaker, for any basis.
- **What was said or seen.** No quote and no file name of a spoken or seen claim: a sentence or
  a meeting's file name can identify the person as surely as their name.
- **A stance known only secondhand.** It is hearsay until the seat it is about confirms it;
  Before a meeting is where the person finds it.
- **Free text**: an open question, a summary, or the person's own reading. Open questions go to
  people through "Copy what to ask", not to the sponsor.

The right panel says how much was left out, by kind, so the person knows the report is not the
whole folder: spoken and seen claims whose words are withheld, secondhand stances, open
questions, and documents with the person's own reading.

A seat's title and the name of whoever holds it can still appear, as an answer ("decided by:
claims team lead") or as the seat that made a promise. Those are facts about the organization,
not about who spoke.

## Flow

1. The person opens Organization and presses **Report** on the switch (now List · Org chart ·
   Before a meeting · Report). The address keeps the view.
2. The page shows the report. Pressing a line opens its document; Back returns to the report at
   the same place.
3. **Copy the report** puts it on the clipboard as Markdown, with the same sections, lines and
   evidence as the page.

## States

| State | What the person sees |
|---|---|
| Reading | The screen's ordinary reading state; the switch stays usable. |
| Nothing found | A stage: "Nothing to report yet." and one line saying the report fills as accounts differ, documents fall out of date and promises pass their date. |
| A turn is running | The report as last read; it is read again when the turn ends. |
| Read failed | The screen's ordinary failed state with Read again. |
| Narrow | Paper and practice stack, paper first; the panel goes below. |

## Copy

| Key | English | Korean |
|---|---|---|
| view | Report | 보고서 |
| title | Organization findings · {date} | 조직 현황 · {date} |
| basis | Based on {sources} sources and {claims} claims, {from} to {to} | 자료 {sources}개, 주장 {claims}개 기준 · {from} ~ {to} |
| section 1 | Where paper and practice differ | 문서와 실제가 다른 곳 |
| paper / practice | Paper / Practice | 문서 / 실제 |
| no answer now | No answer stands now | 지금은 답이 없어요 |
| section 2 | Where there is more than one answer | 답이 하나로 모이지 않는 곳 |
| section 3 | Held by no one | 주인이 없는 것 |
| section 4 | Goals that pull against each other | 서로 부딪히는 목표 |
| wanted by | Wanted by {names} | 원하는 곳: {names} |
| section 5 | Not known yet | 아직 모르는 것 |
| section 6 | Promises past due | 기한 지난 약속 |
| said | Said {count} times, latest {date} | 말 {count}건 · 최근 {date} |
| seen | Seen {count} times, latest {date} | 본 것 {count}건 · 최근 {date} |
| more written | {count} more documents | 문서 {count}개 더 |
| panel title | What this report leaves out | 이 보고서에 넣지 않은 것 |
| panel line | Nobody is named as a speaker, and nothing said is repeated. | 누가 말했는지와 들은 말 그대로는 넣지 않아요. |
| left out: words | {count} spoken or seen claims, counted and dated only | 말·본 것 {count}건: 건수와 날짜만 |
| left out: secondhand | {count} stances known only secondhand | 전해 들은 말 {count}개 |
| left out: questions | {count} open questions | 열린 질문 {count}개 |
| left out: readings | {count} documents with your own notes | 직접 쓴 메모가 있는 문서 {count}개 |
| copy | Copy the report | 보고서 복사 |
| nothing | Nothing to report yet. | 아직 보고할 것이 없어요. |
| nothing line | It fills as accounts differ, documents fall out of date and promises pass their date. | 어긋나는 곳, 낡은 문서, 기한 지난 약속이 생기면 채워져요. |
| back | Back to the report | 보고서로 돌아가기 |

Relation and type words are the screen's existing ones.

## What the command answers

`organization_report(rootPath, today)` in the crate `organization-documents`, read-only:

```
Report   { basis, paperAndPractice: Finding[], moreThanOneAnswer: Finding[],
           heldByNoOne: Holding[], goalsPull: Pull[], notKnown: Missing[],
           pastDue: Late[], leftOut }
Basis    { sources, claims, from, to }            dates null when there is no claim
Finding  { slug, title, type, says, paper: Side[], practice: Side[] }
           section 2 puts every answer in `practice` and leaves `paper` empty
Side     { answer, to, retired, written: Written[], writtenMore, said: Heard|null,
           seen: Heard|null }
Written  { when, source, quote, quoteChecked }
Heard    { count, latest }
Holding  { slug, title, type, hold }
Pull     { goal: Ref, against: Ref, wantedBy: Ref[], againstWantedBy: Ref[] }
Missing  { slug, title, type, says }
Late     { slug, title, promisedBy: Ref|null, due, daysLate }
LeftOut  { spoken, secondhand, openQuestions, readings }
```

It decides nothing a second way: standing answers, accounts that differ, out-of-date paper,
holders, tension and past due come from the computation the overview and the chart already
use. The answer has no field that could hold a speaker, a spoken quote or a spoken claim's
file, so the rule is a property of the shape and not of the caller.

## Edge cases

- A place that is both out of date and differing is one line, the retired written answer and
  the standing written answers together on the paper side.
- Out-of-date paper with nothing standing in its place: the practice side says no answer
  stands now.
- An answer backed by both written and spoken claims is on the paper side, and shows both.
- A pulling pair recorded from both goals is one pair, ordered by title.
- A goal wanted by nobody firsthand still appears in its pair, with no names under it.
- A promise with more than one standing `promised_by` names none.

## Privacy

Nothing is sent anywhere; the clipboard is the person's own act. The written quotes are the
customer's own documents, and their file names are shown as they are in Sources: a person who
names a file after its author will see that name in the report, on the page, before copying.

## Out of scope

- Choosing lines one by one: the person edits the pasted Markdown.
- A version that names speakers, and a handoff document for a colleague: the folder itself,
  opened in Atlas, is the handoff.
- The as-is description of who decides what: that is the org chart.
- A paragraph written by an agent, a file written into the folder, a PDF or slides.

## Slices

1. **Rules** (Rust): the command, its golden file, the cases below.
2. **Screen** (TypeScript): the fourth view, the page, the Markdown, two browser journeys.

## Acceptance criteria

1. A fixture with a spoken claim by a named seat and a quote found nowhere else: the
   serialized report contains neither the quote nor the spoken claim's file name, and the
   claim is counted in `Heard` and in `leftOut.spoken`. Removing the rule fails the test.
2. A stance known only secondhand is absent from `goalsPull` and counted in
   `leftOut.secondhand`; the same stance said firsthand is present.
3. Section 1 takes an out-of-date document, and a differing place with one written and one
   spoken answer; a place where two spoken answers differ is in section 2 and not section 1;
   two contradicting documents are in section 2.
4. An open question's text and a document's reading appear nowhere in the report, and both are
   counted.
5. The Markdown holds the same sections, lines and evidence, in the same order, as the page.
6. Opening a line and going back returns to the report; none of it starts an agent session or
   makes a request off the page's host.
7. On 5,010 documents the command adds no more than 30 ms to the folder read.

## Risks

- The engineer may want one named quote in the report. They can copy it from the list; the
  report will not offer it, by design.
- A count and a date can still identify a speaker in a team of two. The page shows exactly what
  will be copied, so the person can remove a line.

## Revisions

- 2026-12-04: first version.
