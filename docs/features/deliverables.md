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

Two native reads give everything: `organization_deliverables` lists the files
with the count of their lines' marks, and `organization_deliverable` judges one
file line by line against the folder. The crate `organization-documents`
computes both; the screen draws them and decides no rule. Every deliverable is
read whole when the list is read, so the list can draw each line's mark in
order.

- **No organization documents yet:** a stage that sends the person to
  Organization: "Read your sources in Organization first."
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

The report for the customer's sponsor, unchanged from its time as
Organization's fourth view: `organization_report` computes it, it stays as last
read while a turn runs, and every line opens its document in Organization's
list, scrolled to its relation. Copy the report starts no agent and sends
nothing out of the computer.

## A deliverable

The kind and date, the title, then the count of each mark that occurs as its
shape and a number, with a legend of the seven shapes behind a quiet hint at
the right. Then each section's heading and its lines as rows, the mark in the
left margin:

| Mark | Shape |
|---|---|
| On paper | the page |
| Said | the speech mark |
| Seen | the eye |
| Unsettled | `≠` in the organization's differ colour |
| Gone | a struck ring |
| Not known yet | a ring holding `?` |
| Unsupported | an empty ring |

A proposing line with no citation has an empty margin. A flagged line carries
a small dot on its mark and one quiet line under its text: the numbers not in
the folder, or that it carries a speaker's words.

**Pressing a line** shows, beside the document, each place it cites as
`document title · relation`, its mark, and its standing answers, each with
how many written, said and seen claims stand behind it and the latest date, and
**Open in Organization**, which opens that document in the list with the
relation marked. An unsettled place adds that ruling it in Organization changes
the mark. The panel never shows a quote or a speaker.

**Actions**, at the document's top right:

- **Copy** puts the Markdown on the clipboard: the title, each section heading
  and each line as a list item, without citations and without `## Mine`. For a
  weekly update or a scope, while a line carries a speaker's words the button
  is replaced by a line naming how many, and pressing it scrolls to the first.
  The first copy of a customer document in an app session shows once: "Read it
  before you send. A mark says what a line rests on, not that it is true."
- **Ask to fix the marked lines**, shown only while a line is unsupported, gone
  or flagged: one agent turn.
- **Show in Finder** selects the file.

A file that breaks the shape shows why and its text as it is.

## The two requests

Both run in the dock beside the tab, as Organization's read does, and the dock
shows one line for each: **Write: Scope** (and so on), and **Fix 3 lines**,
with See what was sent. They are written in English and Korean; another
language gets the English text and the answer-language sentence.

- **Write** names the one file it writes, `deliverables/<today>-<kind>.md`
  (`-2`, `-3` when taken), the kind with its sections in order and whether each
  states or proposes, how to cite, every place of the folder with its standing
  answer and basis (and each place nobody has answered yet), and, for a
  customer kind, what a customer document must not carry.
- **Fix** names the file and each marked line with its reason, and asks for
  exactly those lines to be rewritten and `## Mine` left alone.

When a turn ends the list and the document are read again; a written document
is selected. While a turn runs, its file is a row in the list until the file
can be read.

## Writes

Every session's write judge sends a file directly in `deliverables/` (a
Markdown name starting with neither `_` nor `.`) to the crate, which refuses a
change under `## Mine` and a `kind:` key in the frontmatter, each with its own
advice line. A deliverable turn writes nothing else in the folder: only
`deliverables/<YYYY-MM-DD>-<kind>.md` or `-<n>.md` from 2 up, the names the
screen gives, with the kind one of `weekly`, `scope` and `field-note`. Any
other file under `deliverables/` (`_template.md`, `notes.txt`, `x.MD`) is
refused, so every write a turn lets through reaches the crate's judge. A
write outside the folder is left to the app's own rules.

## Not yet

The deliverable turns do not ring the rail or appear on the work-run board as
Organization's read does, and they do not count as the folder's one writer for
another screen's turn. A file that breaks the shape has no action that asks the
agent to correct it.
