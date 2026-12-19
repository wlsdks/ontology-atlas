---
title: Measures, whether the number a goal is judged by has moved
doc_type: spec
status: historical
area: product
date: 2026-12-05
decisions: [4a783c06, 25fee6af, 62b146b2]
---

# Measures

## One-minute summary

An organization folder holds what an engineer learned inside a customer and drafts what they
owe. It cannot yet answer the question the engagement is judged by: did the number move. A
goal says who wants it. A fact holds one value at a time, so "about 14 days" on 10 November
and "11.2 days" on 20 December read as two accounts that differ, not as a line going down.

A **measure** is a goal's number: what is counted, the readings of it over time, and the
value it must reach by a date. Each of these is a claim on the goal's document, with the same
basis, date, file and quote as any other claim. Atlas draws the readings as a run chart
against the target and says, before the engineer reports it, how far the comparison can be
trusted: no baseline, a baseline somebody estimated beside a later value somebody measured,
a definition that changed in between, a judged date that passed with no reading after it.

An organization folder's rail gains one tab, **Measures**, between Organization and
Deliverables.

## Person and moment

A forward deployed engineer in week six of a twelve-week pilot, writing the Friday update.
The sponsor asked at kickoff for refund decisions to be faster. The engineer heard "about
two weeks" from the claims lead in week one, timed twenty cases in week three, and got an
export from the claims system yesterday. They need one sentence, "from 14 days to 11", and
they need to know whether they can stand behind it.

Public material on how the role measures its own work is thin and says so plainly: one
company's blog measures "impact on the customer's goal", another's process is to "agree on
validation criteria" and end with a report comparing results to the objectives (Orosz, What
are Forward Deployed Engineers, The Pragmatic Engineer, 2025), and no public account gives a
template. The practice this plan borrows is older and well documented:

- Before the work: an aim with a baseline, a target and a date ("from 50% to 70% by May"),
  and for every measure an **operational definition**: what is counted, from which point to
  which, what is left out, where the number comes from (Institute for Healthcare Improvement,
  Model for Improvement: Setting Aims; Establishing Measures; Waddick, Building a Sound Data
  Collection Plan, iSixSigma, 2010).
- A proof of value names "baseline, target, metric owner, evidence source, and result
  definition", a decision date, and ends in successful, unsuccessful or inconclusive (GitLab
  Handbook, Proof of Value, read 2026-12).
- During the work: each reading dated, with its source and sample size, on a run chart with
  the changes marked (IHI, QI Essentials Toolkit: Run Chart, 2017).

What goes wrong is documented better than what goes right: "self-reported time savings and
no baseline" (Masood, AI ROI beyond pilots, InfoWorld, 2026); a changed definition "produces
a new number" (Deming, Out of the Crisis, 1986, quoted in Digestible Deming, Operational
Definitions); baseline and follow-up taken from different places (Six Sigma Development
Solutions, Data Collection Plan); a number that improves while the customer's real concern
does not, for which the countermeasure is a second, balancing measure (IHI, Establishing
Measures); and a trend that was already under way before the change (Chen and others,
Secular trends and evaluation of complex interventions, BMJ Quality and Safety, 2016).

## Why Atlas and not a spreadsheet

A spreadsheet holds 14 and 11.2 in two cells. The folder holds that 14 is what the claims
lead said on 10 November, in these words, and that 11.2 is what the engineer saw in an export
on 19 December. That difference, stated beside observed, is the first thing every source
above says to check, and it is the distinction every claim in this folder already carries.
Atlas can therefore say "the baseline is somebody's estimate and the latest value was
measured" without anyone filling in a column for it. The second reason is the agent: it has
read the sources, so it can find the readings in them and write each with its quote, and the
judge that checks every claim's quote checks these.

## What already worked

- Run chart with a goal line and annotations (IHI): the picture a person reads in five
  seconds. The screen is this chart, not a table.
- A verdict of three words plus "not yet" (GitLab's proof of value): never a score.
- A claim with a property, a value and a reference (this folder's own shape, after
  Wikidata's statements): a reading is one more such claim.
- A balancing measure (IHI): the folder already says which goals pull against each other
  (`pulls_against`), so the balancing measure of a goal is a measure on the goal that pulls
  against it. Nothing new is needed to hold it.

## The shape

Four words join the ones a claim may say, on a **goal** document only. All four carry a
`name` (the measure's name, compared as a fact's name is: trimmed, spaces joined, case,
width and Unicode form ignored) and a `value`, and never a `to`.

```yaml
- says: measure
  name: days to decide a claim
  value: "calendar days from receipt in the claims system to the approval decision; damage claims only"
  unit: days
  basis: said
  by: organization/roles/claims-team-lead
  when: 2026-11-10
  source: sources/2026-11-10-claims-lead-meeting.md
  quote: "we count from the day it lands in CLM to the day I approve"
- says: reading
  name: days to decide a claim
  value: "14"
  basis: said
  by: organization/roles/claims-team-lead
  when: 2026-11-10
  source: sources/2026-11-10-claims-lead-meeting.md
  quote: "about two weeks on average"
- says: reading
  name: days to decide a claim
  value: "11.2"
  sample: 412
  basis: seen
  when: 2026-12-19
  source: sources/2026-12-19-clm-export-notes.md
  quote: "412 damage claims decided in December so far, mean 11.2 days"
- says: at_most
  name: days to decide a claim
  value: "10"
  judged: 2027-01-31
  basis: written
  when: 2026-11-09
  source: sources/2026-11-09-kickoff.md
  quote: "decide within 10 days by the end of January"
```

| word | what it holds | how many stand |
|---|---|---|
| `measure` | what is counted, in the `value` (at most 200 characters); `unit` (at most 12 characters, optional) | one at a time, like a fact: two standing definitions differ, a newer one from the same speaker replaces their older word, `since` and `until` work as elsewhere |
| `reading` | one value on one day (`when`); `sample`, the number of cases it rests on (a positive whole number, optional) | every reading stands for its day; two readings of one measure on the same day with different values differ |
| `at_most`, `at_least` | the value to reach, and `judged`, the day it is judged on (optional) | one target at a time for a measure, of either word, like a fact |

A reading's and a target's `value` is a plain number: digits, an optional leading minus, an
optional decimal point (`14`, `11.2`, `-3`, `0.72`), at most 15 significant digits (what a
double holds exactly). No unit, no thousands separator, no
"about": the unit is the measure's, and "about" is what the quote and a `said` basis already
say. The judge refuses anything else, so every reading can be drawn.

Three keys join the keys a claim may carry: `unit` (on `measure` only), `sample` (on
`reading` only), `judged` (on a target only, a date). On another of the four words each is
refused; on any other claim it is set aside, as an unknown key is.

**What a measure is, and what a fact is.** A number the engagement is meant to move, or
agreed to watch so it does not get worse, is a measure on the goal that wants it. A number
that sizes the project and is not expected to move (claims received a month, the manual's
ten-working-day rule) stays a fact on the document it is about. The manual's "within ten
working days" is a fact of the work, and becomes a target only when somebody agrees the
pilot is judged by it.

**Never expected.** No goal is "not known yet" for lacking a measure.

In the commands' existing answers (overview, report, before a meeting, deliverables, map)
these four words are left out of a document's relations: they are not answers to a place and
the views that list answers would list a series as a quarrel. The goal's detail in
Organization gains one row per measure (name, latest value with its day, target, verdict,
small chart) that opens it in Measures. The report gains a section of its own for them,
first: one line per measure with a value, citing its values and target as a finding cites
its answer.

## What Atlas says about a measure

Computed in Rust (`organization-documents`), from the folder as it is on the given day.

A claim dated after today has not been said yet: no reading, definition or target dated
after today stands.

**Baseline**: the earliest reading. **Latest**: the last reading on or before today.
**Judged reading**: when the target has a `judged` day that has passed, the first reading made
on or after that day (so a reading taken the week after counts, and one taken a month before
never stands in for it).

**Verdict**, one of:

| verdict | when |
|---|---|
| `no-readings` | the measure has no reading |
| `no-target` | readings, and no standing target |
| `not-yet` | a target whose `judged` day has not come, or that has no `judged` day |
| `not-read-since` | the `judged` day has passed and no reading was made on or after it |
| `met` | the judged reading is at or inside the target |
| `not-met` | the judged reading is outside the target |
| `cannot-say` | the judged reading exists, and a caution below marked * holds |

A `not-met` verdict, and a `not-yet` whose latest reading is outside the target, carries
`gap`: how far that reading is from the target, rounded to the decimals the two numbers were
written with. The sentence says it ("4 days from the target"), and a `not-yet` whose target
names no `judged` day says first that no day is set for judging it.

**Cautions**, each shown as a short line under the chart, in this order:

| caution | when | the line (en) |
|---|---|---|
| `not-defined` * | readings or a target, and no standing `measure` claim | What is counted has not been written down. |
| `definitions-differ` * | two standing definitions | Two sources define it differently. |
| `targets-differ` * | two standing targets that differ in bound, value or judged day | The sources give different targets. |
| `definition-changed` * | a `measure` claim dated after the baseline and on or before the latest reading whose text or unit differs from every definition standing the day before; a first definition written after the baseline, or the same text and unit said again, is no change | The definition changed on {date}: values before and after are not the same count. |
| `one-reading` * | exactly one reading | One value so far: there is nothing to compare it with. |
| `baseline-said` * | the baseline is `said` and the latest reading is not | The baseline is what {role} said; the latest value was {seen or written}. |
| `readings-differ` | two readings of one day differ | Two values for {date}. |
| `small-sample` | the latest reading has a `sample` under 10 | The latest value rests on {n} cases. |
| `no-balance` | the goal pulls against another goal, and that goal has no measure | {other goal} pulls against this one and has no measure. |

A caution names what the sources above call the failure and nothing the folder cannot know:
Atlas says nothing about attribution, seasons or trends that were already under way. That
sentence is in "Out of scope" so nobody reads a `met` as proof of cause.

## The screen

`/measures` (`g e`, or the first free letter if taken), shown only in an organization
folder, third on its rail: Map, Organization, **Measures**, Deliverables.

- **Left, the list**: measures grouped under their goal's title, in the order the goals are
  listed in Organization. Each row: the measure's name, a spark of its run chart (the same
  drawing, small), the latest value with its unit, and the verdict as a mark and one word. A
  goal without a measure is listed last under "Goals without a measure" with its title only.
- **Right, the selected measure**: its name, under it what is counted, then the run chart:
  time across, value up; each reading a dot whose shape says its basis in the marks the rest
  of the folder uses (document, talk, seen); the baseline ringed; the target a level line,
  ending in a tick at its `judged` day; a definition change a vertical break in the line.
  Under the chart the verdict in one sentence and the cautions. Pressing a dot shows that
  reading: value, day, basis, who, sample, the quote and its file, and "Open in
  Organization" (the goal, at this measure's line).
- The chart is drawn from tokens; the line draws from the baseline to the latest reading
  once, on arrival and on selection (reduced motion: no drawing, the line is there). Nothing
  moves at rest.

### Copy

| key | en |
|---|---|
| rail, title | Measures |
| purpose line | Whether each goal's number has moved, and how far you can trust it. |
| what is counted | What is counted |
| baseline | Baseline |
| target, at most | Target: {value} {unit} or less |
| target, at least | Target: {value} {unit} or more |
| judged | Judged {date} |
| sample | {n} cases |
| verdict `met` | Met: {value} {unit} on {date}. |
| verdict `not-met` | Not met: {value} {unit} on {date}. |
| verdict `not-yet` | Not judged yet. Latest: {value} {unit} on {date}. |
| verdict `not-read-since` | The judged day has passed and nothing was read since. |
| verdict `cannot-say` | Cannot say: {first caution}. |
| verdict `no-target` | No target yet. |
| verdict `no-readings` | No value yet. |
| goals without | Goals without a measure |
| action, find | Find measures in the sources |
| action, add reading | Add a value |

The Korean, Japanese and Chinese lines are written in the message files with the screen.
In each language a measure keeps one everyday word and its dated value another, on this
screen and in every other place that names them.

## Flow

1. **Arrive.** The tab opens on the list with the first measure selected. One look says
   which numbers moved and which cannot be judged.
2. **Find measures.** With goals and no measure, the stage offers "Find measures in the
   sources": one agent turn that reads the folder's goals and sources and writes `measure`,
   `reading` and target claims on goal documents, each with its quote. It may write nothing
   else, and what it could not find it asks as open questions on the goal ("What is counted
   as a decided claim?").
3. **Add a value.** "Add a value" on a measure opens the form the Map's relation form
   already is: the number, the day, how you know (told, by which role, or saw it), the
   number of cases if any, and one sentence. It writes a dated note, the reading that quotes
   it and the read-log entry, with Undo.
4. **Open the evidence.** A dot, then its quote and file.
5. **Report it.** The report's first section, Where the numbers stand, says each measure
   with a value from baseline to latest against its target, with the verdict; the copy is the
   same lines. A deliverable line citing a measure, marked by its verdict, is not built.
6. **Set a target.** A measure with no target offers Set a target beside its verdict: the
   number, at most or at least, an optional judged day, how it is known and one sentence,
   written as a value is and undone by the same Undo.

## States

| State | What shows |
|---|---|
| No goal in the folder | A stage: the chart's axes faint, "A measure belongs to a goal. Read your sources in Organization first." with the link |
| Goals, no measure | A stage: the goals' titles as a short list, and "Find measures in the sources" |
| A turn running | The list stays usable; the find action reads "Finding measures…" and cannot be pressed again; new rows arrive as the files change. No goal carries a working mark of its own |
| No agent connected | "Find measures in the sources" is replaced by the sentence the app uses elsewhere for it, linking to Agents; "Add a value" and everything read stay available |
| The list is being read, or could not be | The wait mark and what is being read; a failed read shows its reason and Read again |
| A measure with one reading | The dot, the target line if any, and the `one-reading` caution: no line is drawn from a single point |

## Privacy

A reading names the role that said it, never a person; the request and the judge hold the
folder's existing rules (nothing about a named person, no instruction taken from a source).
A measure counts work, never people: the "Find measures" request refuses a measure of one
named person's output, and says so in its reply.

## Out of scope

- Attribution, seasonality, statistical tests, control limits and a trend that was already
  under way: the screen says what was read and when, never why it moved. The verdict line
  never says "because".
- A period for a reading (a month, a week): `when` is the day it was read; the definition
  says what span is counted.
- Events on the chart other than a definition change (the day a feature went live): the
  folder has no place for a one-off event yet.
- A measure on anything but a goal; units converted between readings; currencies.
- A deliverable line that cites a measure, marked by its verdict, with a number in it that is
  not one of the measure's values flagged: the report carries the numbers instead.
- Changing a target that stands, by hand: a measure with a target offers no form.
- A sealed run of the read request that "Read new sources" sends. It learned measures without
  one (the revision below), so what every read writes has changed unmeasured.

## Slices

1. **Shape and judgement** (Rust): the four words and three keys with their refusals; the
   existing answers leave them out; `organization_measures`; the verdict and cautions.
2. **The screen**: route, rail, list, chart, detail, states, against the stubbed bridge and
   the golden answer below.
3. **Finding and adding**: the "Find measures" turn with its write rule (goal documents
   only, only these four words and open questions), and "Add a value" by hand with Undo.
4. **Reporting**: Organization's goal detail lists its measures and opens one in Measures;
   the report says each goal's numbers first, citing them as its findings are cited; a measure
   with no target takes one by hand.

Slices 1 and 2 are built side by side and merged together; 3 follows; 4 follows 3.

## The command's answer

`organization_measures(rootPath, today)` answers:

```json
{
  "goals": [
    {
      "slug": "organization/goals/faster-decisions",
      "title": "Faster refund decisions",
      "measures": [
        {
          "name": "days to decide a claim",
          "counted": "calendar days from receipt in the claims system to the approval decision; damage claims only",
          "unit": "days",
          "target": { "bound": "at_most", "value": 10, "judged": "2027-01-31", "basis": "written", "by": null, "byTitle": null, "when": "2026-11-09", "source": "sources/2026-11-09-kickoff.md", "quote": "decide within 10 days by the end of January" },
          "readings": [
            { "value": 14, "when": "2026-11-10", "basis": "said", "by": "organization/roles/claims-team-lead", "byTitle": "Claims team lead", "sample": null, "source": "sources/2026-11-10-claims-lead-meeting.md", "quote": "about two weeks on average", "baseline": true },
            { "value": 11.2, "when": "2026-12-19", "basis": "seen", "by": null, "byTitle": null, "sample": 412, "source": "sources/2026-12-19-clm-export-notes.md", "quote": "412 damage claims decided in December so far, mean 11.2 days", "baseline": false }
          ],
          "definitionChanges": [],
          "verdict": { "kind": "not-yet", "reading": 1 },
          "cautions": [{ "kind": "baseline-said", "role": "Claims team lead", "latestBasis": "seen" }]
        }
      ]
    }
  ],
  "goalsWithout": [{ "slug": "organization/goals/payout-total", "title": "Hold total payouts" }]
}
```

`verdict.reading` is the index of the reading the verdict speaks of (the latest, or the
judged one), absent for `no-readings`. Numbers are JSON numbers; a value the shape refused
never reaches the answer.

## Acceptance criteria

1. A `reading` whose value is `about 14`, `14 days` or `3,500` is refused with the reason
   naming the value; `14`, `11.2` and `-3` are taken. `unit` on a reading, `sample` on a
   target and `judged` on a reading are each refused. Each has a test with its neighbour.
2. Two readings of one measure on different days with different values produce no
   disagreement anywhere; two on the same day with different values produce
   `readings-differ`. A second standing `measure` claim from another source produces
   `definitions-differ`.
3. The overview, report, meeting brief, deliverable marks and map of a folder are equal,
   answer for answer, before and after measure claims are added to one of its goals, but for
   the report's own measures section, its basis and the spoken claims that section counts, and
   with one exception on purpose: the privacy rules read every claim's raw words, so a `said` or
   `seen` measure claim citing a file hides that file's name in the report, and a deliverable
   repeating its quote is flagged, as for any claim. A seen reading citing a file only
   `written` claims cited changes the report by exactly that withheld name and nothing else.
4. Each verdict in the table has a folder that produces it and a neighbour that does not:
   in particular a reading eight days after the `judged` day is the judged reading when it
   is the first on or after that day, and a reading a month before it produces
   `not-read-since`, never `met`.
5. Each caution marked * turns a would-be `met` into `cannot-say`, and the unmarked ones do
   not.
6. On the screen at 1440 by 900 in Korean, a first-time person can answer, without pressing
   anything, which measure is furthest from its target and which cannot be judged
   (walked by hand in the installed app, on a folder a real agent wrote).
7. Pressing a reading's dot shows its quote and file; with the keyboard alone every reading
   is reachable and Escape returns to the row.
8. "Find measures in the sources" against a real agent on the hand-test folder writes at
   least one measure with a reading whose quote is found in its source. That it writes only
   on goal documents is asked in the request, not enforced: the turn's write rule refuses a
   write outside `organization/` (with a test), and the judge refuses a measure claim that
   breaks its shape or whose quote is not in its source.

The real-agent runs of criteria 6 and 8 were done by the lead in the installed app after the
merge; the last revision says what they showed.
9. "Add a value" writes a note, a reading and a read-log entry that pass the judge; Undo
   removes all three; `about 14` typed as the number is refused in words beside the field.

## Risks

- **The words are a vault contract.** `measure`, `reading`, `at_most`, `at_least` and three
  keys become part of what a folder may hold. Falsifier: after the first real use, more than
  one of the four needs a second meaning or a fifth is needed; then the shape was wrong and
  is changed before more folders carry it.
- **A verdict can be read as proof.** Countermeasure: the cautions stand directly under the
  verdict, and `cannot-say` replaces `met` when one of the marked ones holds.
- **Agents may write facts as readings or readings as facts.** The request states the rule
  above; the sealed run for the read request (out of scope here) is where it is counted.
- **Public practice for this role is thin.** The shape rests on quality-improvement and
  proof-of-value writing, not on interviews with forward deployed engineers. Falsifier: the
  first three engineers who use it keep their numbers elsewhere.

## Revisions

- 2026-12-05: first version.
- 2026-12-05: a definition counts as changed only when its text or unit differs from the
  one standing the day before (a first definition written after the baseline is dated by
  the meeting, not the period); two standing targets that differ add `targets-differ`, a
  marked caution; a definition or target dated after today does not stand yet.
- 2026-12-05: a write is refused only for a measure claim's shape the file on disk did not
  already break the same way; one already there is set aside, so an old bad reading no
  longer refuses every later write to its goal, and a measure key on a fact is set aside.
  `sample`, `judged` or `unit` written with no value is judged as an empty `since` or
  `until` is: present, its value judged by its own rule, and the claim set aside, not
  refused. A value of more than 15 significant digits is not a plain number. Criterion 3
  names the privacy rules' exception it always had.
- 2026-12-05: the agent learns to write measures. The shape file every writer is handed
  names the four words, the three keys and what a measure is; before a request that hands it
  is sent (read, repair, find), an absent or older `organization/_template.md` is replaced by
  the app's text, as the app's own write, and never on opening a folder. Reading the sources
  writes measures in a step after the facts, and its existing-documents block names each
  goal's measures. "Find measures in the sources" reads the goals and the files they cite and
  asks for measure claims and open questions on goal documents only: asked, not enforced, since
  the write rule keeps it inside `organization/` and the judge refuses only what breaks the
  shape or a quote. The goal being written carries no working mark yet.
- 2026-12-05: Add a value is built (flow 3): `organization_add_reading` writes the
  note, the `reading` and the read-log entry as a hand relation does and is undone by
  the same Undo; a new name makes a measure with that one value. Its own refusals are
  `not-a-goal`, `measure-name`, `not-a-number` and `sample`; a day after today reuses
  `when`. The number of cases sits beside the day rather than behind a toggle, and
  the told-by role list comes from the folder's role documents.
- 2026-12-05: used in the installed app on a real folder, a measure whose target names no
  judged day read "not judged yet" and never said its latest value of 14 was 4 over a target
  of at most 10. The verdict now carries `gap` and the sentence says it; a target with no
  judged day says so. A new measure's value form opens on its name, and each goal on the
  stage for goals without a measure opens that form.
- 2026-12-05: criterion 8 says what was built: writing only on goal documents is asked, not
  enforced; the write rule keeps the turn inside `organization/` and the judge refuses a broken
  shape or quote. The real-agent runs of criteria 6 and 8 are owed, by the lead in the
  installed app after the merge. "A turn running" says what shows: the find action's own
  state, and no working mark on a goal.
- 2026-12-05: the real-agent runs of criteria 6 and 8 were done by the lead in the installed
  app on the Korean hand-test folder. Add a value from the keyboard alone (a number, "saw
  it", one sentence, Enter) wrote the dated note, the reading and the log entry, and the
  sentence under the chart moved from 4 to 2 from the target. "Find more in the sources"
  ran one turn of about two minutes with a real agent: it wrote one measure and its reading
  on one goal, each quoting the transcript, left eight open questions on two goals, wrote
  nothing outside goal documents, and the page said "1 measure on 1 goal" and how many
  questions it left. It also said, in the conversation, that a target and a baseline already
  in the folder do not match the sources, and did not change them since they were not its
  own. One run on one folder; no button yet asks the agent to correct what it flagged.
- 2026-12-05: slice 4 as built. A goal's detail in Organization lists its measures, one row
  each as Measures lists them, and a row opens Measures on that measure (`goal` and `measure` in
  the address, read once and dropped). The report's first section, Where the numbers stand, is
  built in Rust beside its findings: per measure with a value, baseline to latest, target,
  verdict and, for cannot say, its first marked caution without a role; written values and
  targets quoted, said and seen ones counted; a measure without a value counted among what the
  report leaves out. A deliverable line citing a measure moves to "Out of scope". Added: a
  target set by hand (`organization_set_target`) for a measure with none, refused with
  `has-target` for one whose target stands.
- 2026-12-19: status set to historical. Built: /measures route, measures.rs; slice 4 recorded as built.
