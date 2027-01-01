---
title: Deliverables
doc_type: feature
status: current
area: product
routes: [/deliverables]
decisions: [25fee6af]
---

# Deliverables

Deliverables is the second tab of an organization folder's rail, after
[Organization](organization.md): what the engineer sends, drafted by their
agent from the folder and kept in it as Markdown under `deliverables/`, with
what each line rests on drawn beside it before anyone sends it. The plan, the
shape of a deliverable and its acceptance criteria live in
[the spec](../specs/2026-12-04-organization-deliverables.md). Only an
organization folder shows the tab; in any other folder `/deliverables` lands
where an unknown address does. `g v` goes to it where the rail shows it.

A deliverable's frontmatter names its kind with `type:` (`weekly`, `scope` or
`field-note`), `title:` and `written:`, as an organization document says
`type:`: `kind:` marks a code concept everywhere else in a vault, so a
deliverable never carries it and never makes the folder a codebase folder.

## What the tab shows

One native read gives everything: `organization_deliverables` reads the folder
once and answers the list, each file with the count of its lines' marks, and
every file judged line by line against that same read, so a row and the
document it opens never disagree. The crate `organization-documents` computes
it; the screen draws it and decides no rule. Until the first read answers, the
list shows the wait mark and offers no kind to write; a failed read says why,
with Read again.

- **No organization documents yet:** the
  [start stage](organization.md#the-start-stage), titled "Nothing to write from
  yet".
- **The list,** at the left: **Where things stand** first (the computed report,
  no agent), then the deliverables newest first, each with its title, kind,
  date and a strip of one small tick per line in document order, coloured by
  its mark, so a document's weak places show before it is opened. A file that
  breaks the shape is a row with a problem mark. Rows have one height.
- **No deliverable yet:** the right side shows the report and the list shows
  the three kinds as rows to press.
- **Write a new one,** in the header: a menu of the three kinds, each with one
  line, in this order: Scope, Note to the product team, Weekly update.

## Where things stand

The report for the customer's sponsor, as it was as Organization's fourth view,
now opening with the goals' numbers: `organization_report` computes it, it
stays as last read while a turn runs, and every line opens its document in
Organization's list, scrolled to its relation.

**Where the numbers stand** comes first, because whether a goal's number moved
is what the engagement is judged by and the findings after it say what stands
in the way. One line per measure that has a value, goals in the folder's order:
the goal and the measure's name, from the baseline to the latest value with
their days (a baseline and a latest value known differently, such as one said
in a meeting and one written in a tally, are two accounts, each named by its
basis, never a change from one to the other), the target in Measures' words with its judged day, and the verdict
as a customer reads it, with its mark: met or not met with the value and day it
was judged on and how far off (a percentage's distance in percentage points),
not judged yet with how far the latest value is
from the target, the judged day passed with no value since, no target set, or
cannot say yet with the caution that keeps it from met. It never says why a
number moved. A baseline caution never names who said it, and a measure's name
that repeats a speaker's words, or names a file a spoken or seen claim cites,
is withheld as a fact's name is. Each line cites the values and the target it
rests on as a finding cites its answer: a written one quoted with its day and
file, a said or seen one counted with its latest day. A measure with no value is
not a line; the panel counts it with what the report leaves out.

A measure line's quoted file name opens the file where the person stands,
with the quote marked, as a claim's source does in Organization; Escape gives
the focus back to the name. A finding's file stays plain text, so each finding
is one Tab stop; its line opens the document, where the file opens. Copy the report writes the same sections, the numbers first, from the
same answer and the same words. It starts no agent and sends nothing out of the
computer.

## A deliverable

The kind and date, the title, then the count of each mark that occurs as its
shape, its name and a number. Then each section's heading and its lines as
rows, the mark in the left margin:

| Mark | Shape |
|---|---|
| On paper | the page |
| Said | the speech mark |
| Seen | the eye |
| Accounts differ | `≠` in the organization's differ colour |
| Gone | a struck ring |
| Not known yet | a ring holding `?` |
| Unsupported | an empty ring |

A relation nobody has answered is not known yet, as Today says of it; gone is a
document or fact that is not there, or an answer that was taken back.

A place that holds several answers at once reads as its weakest answer, each
answer as the strongest basis behind it: a line may state the one that rests
only on someone's word. A proposing line with no citation has an empty margin
and is plain text, not a press. A flagged line carries a small dot on its mark
and one quiet line under its text: the numbers not in the places it cites (full-width
digits read as the numbers they are), or that it carries a speaker's words,
which counts every holder a speaking seat has had, past ones included.

**Pressing a line** shows each place it cites as `document title · relation`,
its mark, and its standing answers, each with how many written, said and seen
claims stand behind it, the latest date and the source files behind it, and
**Open in Organization**, which opens that document in the list with the
relation marked. Pressing a source file opens it with the quote marked, as a
claim's source does in Organization. A place where accounts differ adds that ruling it in
Organization changes the mark. Beside the document where the page has room;
where it does not (a docked conversation narrows it), directly under the
pressed line, brought into view.

**Actions**, at the document's top right:

- **Copy** puts the Markdown on the clipboard: the title, each section heading
  and each line as a list item, without citations and without `## Mine`. For a
  weekly update or a scope, while the title, a heading or a line carries a
  speaker's words there is no text to copy: the button stands unavailable with
  a line naming how many, and pressing it goes to the first of them. A heading
  or the title is flagged on itself, as a line is.
  The first copy of a customer document in an app session shows once: "Read it
  before you send. A mark says what a line rests on, not that it is true."
- **Ask to fix the marked lines**, shown only while a line is unsupported, gone
  or flagged: one agent turn.
- **Show in Finder** selects the file.

A file that breaks the shape shows why and its text as it is, with **Ask to fix
the shape** and Show in Finder.

## The requests

Each runs in the dock beside the tab, as Organization's read does, and the dock
shows one line for each: **Write: Scope** (and so on), **Fix 3 lines** and
**Fix the shape**, with See what was sent. They are written in English and Korean; another
language gets the English text and the answer-language sentence.

- **Write** names the one file it writes, `deliverables/<today>-<kind>.md`
  (`-2`, `-3` when taken), the kind with its sections in order and whether each
  states or proposes, how to cite, every place of the folder with its standing
  answer and basis (and each place nobody has answered yet), and, for a
  customer kind, what a customer document must not carry.
- **Fix** names the file and each marked line with its reason, and asks for
  exactly those lines to be rewritten and `## Mine` left alone.
- **Fix the shape** carries the problem's code and detail and asks for the file
  to be rewritten into the shape of the kind its `type:` names; when it names
  none of the three, the agent chooses one by the content and says which.
  `## Mine` stays byte for byte. It goes through the same door as Fix, and may
  write the file under the name it already has.

When a turn ends the list and the document are read again; a written document
is selected. While a turn runs, its file is a row in the list until the file
can be read.

When the open document leaves the folder by another hand, a notice says so and
**Where things stand** is shown.

## Writes

Every session's write judge sends a file directly in `deliverables/` (a
Markdown name starting with neither `_` nor `.`) to the crate, which refuses a
change under `## Mine` and a `kind:` key in the frontmatter, each with its own
advice line. A deliverable turn writes nothing else in the folder: only
`deliverables/<YYYY-MM-DD>-<kind>.md` or `-<n>.md` from 2 up, the names the
screen gives, with the kind one of `weekly`, `scope` and `field-note`. Any
other file under `deliverables/` (`_template.md`, `notes.txt`, `x.MD`) is
refused, so every write a turn lets through reaches the crate's judge. A
shape fix may also write the one file it rewrites under the name it already
has, when that is a Markdown name the crate judges. A write outside the folder
is left to the app's own rules.

## Work runs

A deliverable turn is a work run, as Organization's read is: the rail rings
while it runs, it appears on the work-run board, and it holds the folder as its
one writer, so no other screen starts a turn beside it.
