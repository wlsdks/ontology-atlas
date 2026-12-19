---
title: Today, how sure an answer is, and what might break
doc_type: spec
status: historical
area: product
date: 2026-12-05
decisions: [4a783c06, fb062ff5]
---

# Today, how sure, and what might break

## One-minute summary

The owner, who will work as a forward deployed engineer, asked two things of the
organization folder: show how far a piece of information can be trusted, and show where
the risk is; and said to judge everything by what a person looking at the screen needs in
order to be helped. A public reading the same week says a graph does not bring a person
back each day; a page of what changed and what is owed does
(`2026-12-05-organization-folder-direction`).

This plan adds three things, all computed in Rust from claims the folder already holds:

1. **How sure**: every standing answer gets one of four steps (firm, stated, thin,
   accounts differ) and the reasons for it. Not a number.
2. **What might break**: risks found from where blocked, opposed, thin or differing things
   sit on what the work rests on, each with its reasons and one next move. Never typed,
   never an opinion about a person.
3. **Today**, a new first tab of an organization folder: the one thing to do next, the
   risks in order, promises by day, what arrived since the last look, a few questions to
   ask by whom, drafts waiting, and one field that takes anything typed.

Mockups on the hand-test folder's real data were sent to the owner on 2026-12-05; "What
the mockups showed" records the lead's review. The owner's answer is recorded in
Revisions when it comes.

## Person and moment

Monday morning, third week inside a customer, alone. Before the first meeting the engineer
needs to know in half a minute: what am I late on, what am I waiting for, what changed
since Friday, and which of the things I am about to say rests on one person's word.

## Why Atlas and not a task list or a risk log

A task list knows nothing of the organization; a risk log kept by hand is a snapshot of
week two. Here each row is derived from records that carry who said it, when, and a quote
found in a source, so a row can be opened down to the sentence it rests on, and it changes
when the folder does.

## What already worked elsewhere

- **Steps with reasons, not a score.** Intelligence reporting grades the source and the
  information separately (the NATO "Admiralty" grading); medicine grades certainty of
  evidence in four steps and writes why it was lowered (GRADE; Guyatt et al., BMJ 2008);
  newsrooms ask for two independent sources.
- **What changed and what is owed as the first screen**; a graph as the view around one
  record (the reading in the direction plan: user threads on a note tool's graph view,
  2023 to 2024; the daily-note practice, Appleton 2022).
- **Repeats are ignored.** Each repeated reminder cut acceptance (Ancker et al., 2017):
  a row shown and dismissed does not return until its record changes.
- **A hand-kept risk log goes stale** (practitioner accounts of RAID logs): compute it.

## How sure

For each standing answer (an answer no ruling removed), from its claims and today's date.
A **voice** is one independent account: `seen` is the engineer's one voice; a `said` claim
is the voice of its speaker; a `written` claim is the voice of its source file. **Own
ground** is a speaker talking about their own seat, their own unit, or something their
seat or unit does, owns, decides or promised. **Fresh** is a newest claim within the
window.

| Step | Rule, first that holds | Reasons shown |
|---|---|---|
| Accounts differ | the relation takes one answer at a time and two stand | both answers, each with its voices |
| Firm | fresh, and either seen or at least two voices | the voices, the newest day |
| Stated | fresh, with one voice that is written or own ground; or what would be firm but is no longer fresh | the one voice and its day; "nothing newer than N days" |
| Thin | anything else: one voice speaking of another's ground, or a stated answer no longer fresh | the one voice, how old |

The window is 60 days. `assumption`: one figure for every relation; to be judged in the
owner's use (a manual's threshold ages slower than a promise's state).

Where it shows: a three-part mark (three, two or one filled parts; told apart without
colour) and the reason line beside each row of the Map's panel and Organization's detail;
on the Map and on Flow a thin answer's line is drawn fainter and a firm one at full ink,
with no new hue; a report or deliverable line that rests on a thin answer is flagged and
counted.

**I checked this.** On a row that is not firm, shown when the row is hovered or focused:
how (saw it, or told by a seat) and one sentence. Rust writes one more claim through the
hand writer (`new_relation`'s path: the dated note, the claim, the read-log entry, the
judge), so the step rises because another voice stands, and Undo takes it back.

## What might break

Computed per folder; each risk names its kind, the documents it is about, its reasons (the
answers it rests on, each with its step) and one next move.

| Kind | When | Next move |
|---|---|---|
| Blocked | an open promise is past its due day (the existing signal), or is due within two days and its state has not moved | the promiser's seat to ask; a follow-up draft when the playbook exists |
| Differing on the path | a decision some work `needs`, or a system some work `uses`, has an answer whose accounts differ, or whose decider or access grant is not known | the seats whose accounts differ, to ask |
| Opposed | a goal has a standing `opposed_by`, or two goals `pulls_against` each other | the seat that opposes, and the seat that wants |
| One seat | one seat is the standing decider of three or more decisions, or the only grant of access to a system that work uses | none computed: it is shown so it is known |
| Thin and load-bearing | a thin answer on a document that four or more others link to | the voice that could confirm it |

Order: blocked by days late, then differing on the path, opposed, one seat, thin and
load-bearing; within a kind, by how many documents link to what it is about. `assumption`:
the thresholds (two days, three decisions, four links) are first figures.

A promise is "mine to give" or "mine to receive" only when the engineer has said which
seat is theirs: one choice per folder, kept on this computer, asked once on Today.

## Today, the tab

First in an organization folder's rail. Route `/today`. The app only.

- **The field**: one line at the top, "Write down what you just heard". Enter keeps it as
  a dated note in `sources/notes/` (the existing typed-note path); reading it into records
  is the read turn, started by the person, or by the assistant once that exists.
- **The first risk** large, with its one action; the rest as rows of one height, each
  with its kind, what it is about, how sure, and whom to ask.
- **Promises** on one line of days, then rows: what, from whom to whom, the day, how late
  or how soon.
- **New since the last look**: answers written since the day this person last opened
  Today (kept on this computer), each with its step; in a folder shared through Git, who
  recorded it.
- **To ask**: the open questions that sit on a risk first, at most four, by whom to ask,
  with the total beside "all" (the hand-test folder holds sixty: a number that large is
  noise as a headline).
- **Drafts waiting** under Deliverables, and sources not yet read.
- **A day with nothing**: one sentence and the next five days of promises. No empty boxes.
- A row opens in place (a list at the left, the detail at the right), down to the claims
  and quotes; "Show on the Map" from there.

## States

| State | What is shown |
|---|---|
| No seat chosen | Promises without "mine"; one quiet question which seat is the person's |
| Nothing changed, nothing owed | The one sentence and the next five days |
| First open | "New" counts from the folder's first read; said as such |
| A folder with no documents | The folder's own first-read stage, as today |
| A turn running | Its own state on the row that started it |

## Acceptance criteria

1. The crate answers the step and reasons of every standing answer of a fixture folder,
   golden-tested, with a neighbour for each rule (one voice against two; own ground
   against another's; fresh against one day past the window; one answer against two).
2. The crate answers the risks of a fixture folder in order, each kind present once with
   its neighbour that is not a risk (a promise due in three days; a decider of two
   decisions; a thin answer on a document three others link to).
3. "I checked this" writes one claim, the step in the next answer is higher, and Undo
   restores every file byte for byte.
4. Today's answer for the fixture lists the first risk, the promises by day, what is new
   since a given day, and at most four questions with the total (golden).
5. The existing answers (overview, signals, report, map input) do not move for a folder
   read on the same day (their goldens are unchanged).
6. Journeys on the stubbed bridge: Today opens first in an organization folder; the first
   risk's row opens its detail and Escape returns focus; a typed note is kept with Enter
   after an IME composition ends; a day with nothing shows the one sentence.
7. Used by hand in the installed app on the hand-test folder for three working days: the
   lead writes down each morning what Today led with and whether that was the right first
   thing; two wrong mornings of three means the order is wrong.

## Slices

1. Rust: voices, steps and reasons; risks; Today's answer; the command and binding.
2. Today, the tab (after the owner's answer on the mockups).
3. The step marks and "I checked this" in the Map's panel and Organization's detail; thin
   lines fainter on the Map.
4. The seat that is the person's; promises as mine to give and to receive.

## What the mockups showed

Five mockups on the hand-test folder (2026-12-05). Kept: one large first thing with its
draft a press away; rows of one height; the three-part mark read without colour at 12 px;
the calm day as one sentence and five days. To change before building: "To ask" led with
a total of 61, which is noise (hence at most four); the right column was a list of lists;
"I checked this" on every row was loud (hence on hover or focus of a row that is not
firm). The mock's counts (10 differing, 5 not known, 1 past due) did not match the app's
(2, 9, 3): the mock counted by its own reading, and slice 1's golden settles one rule.

## Out of scope

A score or percentage; a risk typed by hand (an open question is the place for a worry);
any opinion about a person; sending anything; the assistant's look-around
(`2026-12-05-engagement-assistant`); a per-relation window.

## Risks

- **A step that looks surer than it is.** Two voices that repeat one rumour count as two.
  The reasons are always shown beside the mark, and "told by" claims keep their speaker.
- **Noise.** Risks capped by rule thresholds, questions by four, and criterion 7.
- **A new first tab moves the Map from first place.** The Map stays one press away and
  Today links into it; the direction plan's reading is the ground for the change.

## Revisions

- 2026-12-05: first draft, from the owner's requests that day and the lead's review of
  the mockups.
- 2026-12-05: slice 1 built in `organization-documents` (`answer_certainty.rs`,
  `risks.rs`, `today.rs`) with the commands `organization_today` and
  `organization_certainty`. Decided beyond the plan:
  - Voices come from an answer's standing claims only; a ruled-out or
    replaced claim adds none. Fresh is at most 60 days old: 60 is fresh, 61
    is not; a claim dated after today counts as fresh.
  - Own ground also covers a stance on a goal (`wanted_by`, `opposed_by`)
    naming the speaker's seat or unit, as the secondhand signal reads a
    stance; otherwise a seat saying what it wants would be thin.
  - The state words hold no step between `promised` and `done`, so "its
    state has not moved" holds for every open promise; due within two days
    counts today as zero.
  - Differing on the path also counts a used system with no standing access
    grant (not an expected relation, so not a signal). Its seats to ask are
    the speakers behind the differing answers and the seats those answers
    name; where nothing stands, the seats the document's open questions ask.
  - One seat counts roles only, one risk per role with its decisions and its
    sole grants; thin and load-bearing is one risk per document, its seats to
    ask those whose word there would be own ground. "Links to" counts the
    distinct other documents with a standing link.
  - An answer arrives on the later of its claim's `when` and the first day
    the read log lists its source, in the log's UTC date: `when` alone would
    miss old paper read this week, the log alone a claim no entry lists.
    With no `since`, new counts from the log's first day.
  - Questions are drawn from every open question, with a seat or not; the
    total counts them all. A draft waiting is a deliverable with no
    `## Mine`. "Nothing owed" is no promise past due. A seat that names no
    role is no seat; a seat that both promised and receives is `give`.
  - `organization_certainty` exists because the step marks of slice 3 show
    in the Map's panel and Organization's detail without Today.
- 2026-12-05: the lead ran slice 1 on the Korean hand-test folder (today 2026-12-05, the
  engineer's seat): 169 standing answers stand as 30 firm, 71 stated, 48 thin and 20 that
  differ (ten places, the signals' own count); twelve risks, led by the engineer's own
  proposal eight days past due and a promise to them due in two days, then seven places
  differing on the path, one pair of goals pulling against each other and two thin
  load-bearing documents; three promises, 61 questions of which four show. That first
  thing was the right one. Decided for the tab from that run:
  - "New" is read from the folder alone in the first version: answers that arrived within
    the last seven days, the window said on the page, with no day of a last look kept on
    the computer. On this folder a look "since 2026-12-01" listed all 169 answers, because
    every source was read that week; the tab shows at most six (differing first, then thin
    answers a risk rests on, then the newest), grouped by document, and the total.
    Remembering the day of a last look is local state the local-first rule does not list
    and waits for its own decision.
  - The seat that is the person's is a preference kept per folder on this computer.
  - An organization folder opens on Today.
  - The tab is built from the mock sent to the owner and the lead's corrections above,
    before the owner's reaction: the direction was approved and the corrections are small.
    The owner's reaction, when it comes, is a revision here.
- 2026-12-05: slice 2, the tab, is built (`/today`, first on the organization rail, where an
  organization folder opens). What the build decided beyond the plan:
  - The cap of six new answers, their order and the total are the crate's
    (`NEW_SHOWN`), so the page only lays out what it is given.
  - "Show on the Map" is left out: the Map reads no address parameter, so a link could not
    land on the risk. The detail offers Open in Organization (`?document=&says=`) and the
    claims behind each answer in place.
  - The seat is one local-storage map from a folder's path to a role
    (`ontology-atlas:organization-seat:v1`), the mechanism the search-by-meaning choice
    already uses; nothing is written into the folder.
  - The field's Undo removes the note only while its text is still what was typed.
  - The first risk's own action is "What it rests on", which opens it in place; drafting is
    not offered from Today, since a draft starts an agent turn.
  - A calm day is one column, as the quiet mock drew it: the sentence, the five days, the
    seat line, then one line for the risks (opening the first in place) and the to-ask line.
  - Whom to ask in a risk row names two seats and counts the rest, so no name is cut.
- 2026-12-05: the lead's review of the built tab, corrected:
  - Nobody asks themselves. The crate leaves the person's seat out of a risk's seats to ask
    and marks the risk `mine`; a question and a count per seat for that seat carry `mine`, and
    the tab calls it "me". A risk only the person can move shows no one to ask and nothing to
    copy.
  - A risk whose answer does not stand draws the map's not-known mark in the step column.
  - Organization's detail shows each standing answer's step mark from one
    `organization_certainty` read per settled read of the folder, with why as its title. Only
    the mark: "I checked this" stays with slice 3.
  - A question in To ask wraps whole; its row grows with it.
- 2026-12-05: the independent review of the integration branch, corrected before merge:
  - A folder where nothing has been read (only its template) opens Today on a stage that
    points to Organization, as the States table says; before, the rail's Today called such a
    day calm.
  - A claim dated after today arrives on the day its source was read, and with no read entry
    it is not new at all, so a mistyped year cannot stay "new" until that year.
  - A seat whose file name holds a space is kept, since the folder allows such a name.
  - Undo leaving a changed or missing note alone now has a test of the hook.
  - Decided, with the reviewer's dissent: a seat's own statement about what it decides, owns
    or does counts as its own ground, so said once by that seat it is `stated`, while the
    same answer reported by another seat is `thin`. The reviewer holds that a claim of one's
    own authority is the plan's top risk (a step that looks surer than it is). It stays
    because the seat itself is the closest witness the folder has, and a second account that
    differs already turns the answer to `differ`. Falsifier: on a real folder, two or more
    self-stated "decides" answers turn out wrong once another seat is asked; then holders are
    worked out without the answer under judgement.
- 2026-12-05: the lead used the merged tab as an outside engineer on the Korean hand-test folder
  and found words and marks a first-time reader could not read; corrected:
  - Under the title one sentence says what the page is for, written to read whole if the title
    is one day left to the rail (the owner asked whether a destination needs its name printed at
    all; undecided, so the title stays).
  - The section and kind names are plain words the owner chose: To check first; Promise past due,
    Work relies on it with no clear answer, Goals that clash, Work piled on one seat, Much rests
    on something heard once. A blocked promise not yet late is named Promise due soon, since
    "past due" on a promise due tomorrow would be false.
  - Each risk says why it matters in one sentence from its own facts (the work that rests on it,
    the relation nobody answers or the answers that differ, who opposes, how many things one seat
    alone decides, how many documents rest on a thin answer), then whom to ask as its own
    sentence; one message per shape in each locale, no grammar joined across locales.
  - Thin and load-bearing counts a thin answer only on a relation what links to the document acts
    through. The hand-test folder listed "sales lead, belongs to: sales team": a seat is linked
    from everything it does, so its membership heard once passed the old rule though nothing
    rests on it. Placement in the chart, who holds a seat, end days, steps, time, `about` and free
    facts are left out; the fixture's case is now a decision four documents rest on.
  - A key under the left column names the bars; new answers stand under their document once and
    say their step in words; when every standing answer arrived in the window (`everyAnswerNew`),
    one sentence replaces six rows of news.
  - Questions asked of the person's own seat stand apart under Mine to answer; the seat counts are
    bordered buttons whose names need no Korean particle; the field says that the next read takes
    a note in, and so does the toast.
- 2026-12-19: status set to historical. Built: /today route, today.rs; the merged tab was used 2026-12-05.
