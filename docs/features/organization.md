---
title: Organization
doc_type: feature
status: current
area: product
routes: [/organization]
decisions: [4a783c06]
---

# Organization

Organization is the rail destination of an organization folder: a folder that
describes how a customer's organization runs, from the engineer's notes and the
documents the customer hands over, and holds no code. Its documents live under
`organization/`, carry who said or saw each thing, when, and the exact words,
and never carry `kind:`. The plan, its later slices and their acceptance
criteria live in [the spec](../specs/2026-12-04-organization-folders.md); the
shape of a document is [the shape contract](../specs/2026-12-04-organization-shape.md)
and section 12 of the [specification](../ONTOLOGY-ATLAS-SPEC.md). This page
describes what ships today: the door and the screen.

## Which folder is which

The folder's own files decide, never a setting (`describeVaultShape`):

- Any concept document makes a folder a codebase folder. Its rail is
  unchanged, whatever else it holds, and never shows Organization.
- A folder with documents under `organization/` (the template alone is
  enough) and no concept is an organization folder. Its rail is Organization,
  Wiki, Automations, Agents and Git; below `lg` the bottom bar shows
  Organization and Wiki. In the installed app `/` opens `/organization`.
- An empty folder, or no folder, shows the codebase rail.

`g o` goes to Organization where the rail shows it.

## Starting one

First run asks what the folder will hold. The fourth choice, **An
organization**, writes `organization/_template.md` (the shape contract every
writer is handed, one English text, from `templates/organization/_template.md`)
and an empty `sources/`. It writes no concept starter, agent guide, agent
skills or MCP configuration: those describe code.

## What the page shows

Everything the page shows comes from one native read, `organization_overview`,
which the crate `organization-documents` computes from the files; the page
computes no rule of its own and never reads a claim itself.

- **No folder open:** the open-a-folder stage, titled with the page's lede.
- **The folder being read:** the shared wait. A read that fails says so, with
  Read again; it is never shown as an empty folder.
- **No documents and no sources:** a stage whose one action, Open Sources,
  opens the Wiki's Sources. **Sources waiting and no documents:** the same
  stage with Read the new sources.
- **Documents present:** the drawing, the list and the detail.

### The drawing

Three marks in a row: Written (a page), Said (a speech mark) and Seen (an
eye). A connector joins Written and Said, Said and Seen, an arc beneath joins
Written and Seen, and a loop above Said stands for two people who say
different things (a loop above Written or Seen appears only when such places
exist). Each carries the number of places where those two disagree, counted
from the `between` of each place accounts differ. A connector with a count is
drawn broken where the count sits, and the count selects the list; one with
none is a quiet unbroken line. Under Written, Paper out of date appears when a
written claim no longer stands. Beside the row stand three figures:
Secondhand, Not known yet (relations nobody has answered and every open
question) and Past due. On arrival each connector draws from its two marks to
the break once; with reduced motion it is simply there.

The list opens on the pair with the most places, else Paper out of date, Past
due, Not known yet, Secondhand, and else Everything. A person's own pick holds
per folder. Everything, at the list's head, lists every document by type.

### List and detail

The list groups a pair or Paper out of date by document, Secondhand by the
role or unit it is about, Not known yet by the role to ask (nobody named
last), Past due not at all. It holds one tab stop; Up, Down, Home and End move
the selection. Only the rows near the view are in the page.

The detail is the whole document, scrolled to the selected relation and
marked: each answer, standing ones first, and under it each claim's basis
mark, speaker and holder, date and age, quote and source file. A retired
answer is struck through with why: Ruled out on a date, Replaced, No longer
exists, How it was, or Earlier word. Where accounts differ, each standing
answer offers **This is how it is**: `organization_rule` rules the others out
with today's date, the folder is read again, and a toast offers Undo
(`organization_restore`). Open questions name the role to ask. When the person
wrote under `## My reading`, one line says so; its text is never shown or sent.
Show in Finder selects the document's file. A source file's name opens the
Wiki's Sources; no address selects the file itself yet.

**Copy what to ask** puts the Not known yet rows on the clipboard as a
checklist, one heading per role to ask.

When the crate set claims aside, one line above the list counts them and
names the first reason; it selects a list of every one with its reason.

## Reading the new sources

**Read the new sources** starts one agent turn over at most eight of the
sources no claim cites and the read log does not name, oldest name first. The
request names the folder, the files and the existing documents (slug, type,
title and holder) only inside fenced data blocks, and hands over
`organization/_template.md`. Atlas judges every write of the turn before any
card: a write under `organization/` goes to `organization_judge_write` as the
text it would leave and is allowed only with no problems, else refused with
each problem as a sentence the agent can act on; any other write inside the
folder is refused; a write outside it is left to the app's own rules; when the
judge cannot be reached, the card asks. The turn rings the Organization row and
its card opens this screen. While any turn of the folder runs, from any
screen, neither Read the new sources nor This is how it is can start. When the
turn ends the page reads the folder again, appends the files sent to
`organization/_log.md` (`organization_log_read`), and says from the two reads
alone how many claims were added, how many new places accounts differ, and how
many things are no longer unknown.

## Kept apart from code

An organization document never carries `kind:`, so the map, the concept count
and every concept tool already skip it. The validation does not report its
missing `kind:` (the app's count and `validate_vault`), as it does not for a
wiki page.

## Not yet

Selecting a quote's words in its source, and an address that opens one source
file in the Wiki's Sources.
