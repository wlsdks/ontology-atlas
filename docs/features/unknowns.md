---
title: Unverified
doc_type: feature
status: current
area: map
routes: []
---

# Unverified

Unverified is the second tab of [Review](change-briefing.md), between To review and Merged: what
the open folder's concept documents mark as not verified, the lines in each document's Uncertainty
section (or Open questions, Unknowns, Not checked, Confidence). The person's agent checks them
against the code; the person answers what only a person can decide. Until 2026-12-19 it was its
own rail destination, Unknowns ([the 2026-12-04 spec](../specs/2026-12-04-unknowns-destination.md));
[the 2026-12-19 spec](../specs/2026-12-19-nav-names-ade.md) folded it into Review, and this page
describes what ships.

## Where it appears

- Review shows the tab whenever a folder is open, with or without a repository, as
  **Unverified · N**: the count of every line, from a read that returns the counts alone. The
  count is read after the first paint, and again when the folder changes on disk or an
  Unverified turn ends. Without a folder Review has no tabs, so no Unverified.
- `/changes/?view=unverified` opens Review on it, and counts as the folder's chosen tab. The
  retired `/unknowns` address and `g q` land there ([compatibility redirects](compatibility-redirects.md)).
  Pressing any tab drops the `view` parameter; the tab chosen last for the folder decides again.
- The Review tile carries no count of these lines: the questions for a person are counted on
  For you's tile ([for-you.md](for-you.md)), which lists them with what else waits.
- Once opened, the tab stays mounted behind the other Review tabs until Review is left, so a
  running check keeps its progress and a typed answer stays in its field. While a settle or
  answer turn runs, the rail's Review tile shows the running ring.
- A folder holding only wiki pages has no Review tile, since it reads concept documents. The
  bundled example shows the tab with its documents' lines, read only.
- A plain browser opens no folder, so at this address it shows the page that
  says the app is needed, as every app address does.

## What the tab shows

Review's title bar and its tabs stand above it.

- **No folder open:** the open-a-folder stage, titled with what the tab
  holds.
- **Reading the folder:** the shared wait, only on the first read; a later
  read keeps the screen as it was until the answer arrives.
- **The folder could not be read:** the shared failure stage
  (`ReadFailedStage`): a short title, one sentence and **Read again**, centred
  where the wait stood. The native reader's error is not shown. A failed read
  is never shown as no rows; a later read that fails keeps the rows already on
  screen.
- **No rows:** the shared empty stage: a sample `## Uncertainty` item, the
  sentence that no document marks anything as not verified, that a line
  appears when a concept document lists it under Uncertainty, and **Open a
  concept on the map**.
- **Rows:** one sentence first says what the lines are and that the
  person's agent checks them against the code, removes the ones the code
  answers and leaves what only a person can decide. Below it the tab fills
  the window; the list and the detail scroll inside it. The toolbar counts
  the concepts and lines, and beside it the documents the reader could not
  read, when there are any.

### The pipeline

The lifecycle is drawn once, left to right, and the drawing is the filter.

- **The field** holds every Not checked yet line as a dot: one row per domain
  (in the map's domain order, the concepts no domain holds last under a
  dashed domain glyph), each concept's lines a cluster. A domain's length is
  how much it does not know. A concept's domain is the one the map puts it
  under, read from the same containment. A cluster draws at most 24 dots and
  a row 160, counting the rest as **+N**. The next turn's lines are filled,
  lines in a running turn are rings with a centre point, and lines the last
  turn left unchanged are dashed and empty. Pressing a cluster
  selects that concept's first line, which puts the concept first in the
  next turn; the field's head selects Not checked yet.
- **The agent** sits where the field funnels in. Its tray repeats the next
  turn's lines as up to 12 slots, a gap where the concept changes, then
  **Check N lines against code**, and two short lines: the conversation can
  undo it, and Atlas does not log provider traffic (the full sentence is the
  line's title). With no Not checked yet line the press reads **Nothing to
  read**; when every one is in a reserved document it gives way to a line
  saying so. While a settle turn this page started
  runs, a ring counts the lines whose documents the agent wrote, with
  **Stop**; the field draws the sent lines in flight.
- **The bins** are where lines go after it: **For you to decide** (a
  diamond per line, **Copy N as a checklist**, and what the last answer turn
  left), **Needs a run** (a half circle per line) and **Settled · removed**.
  Pressing a bin's head lists its lines. Before any turn the outlets to the
  bins are dashed; after one each is as wide as the lines that went there, a
  waffle in the agent records the turn a square per line, the lines the turn
  wrote are ringed in their bins, and the unchanged ones curve back to the
  field.
- A line's state is a shape on one ink ladder: hollow for not checked yet, half
  filled for a run, a filled diamond for a person, a check for settled.

### The list and the detail

- **The list** holds every line in one place, in three sections (For you to
  decide, Needs a run, Not checked yet), each headed by its shape, line count
  and concept count, and within each the lines under each concept's title,
  domain and count. It is one tab stop; Up and Down move the selection
  across sections. Only the concepts in view are drawn.
- **Arriving at one line:** `/changes?view=unverified&line=<slug>:<line>` (the
  document's slug and the 1-based line the item starts on) is how For you
  opens a question; `/unknowns?line=` carries it there. It
  is read once, when the folder's rows first stand: the line is selected and
  scrolled into view if the folder holds it, and the address drops it either
  way, so a reload keeps the selection free and a line that appears later
  never selects itself (`src/views/unknowns/model/use-line-arrival.ts`).
- **The detail** shows the selected line's state (and whether the last turn
  wrote it), the line, its concept and domain with **Show on the map** and
  **Open the document**, then what moves it on. A question or a run line
  takes the answer, and below the field what the agent is asked to write:
  the line struck from the uncertainty section, the answer as typed followed
  by "(a person's answer, DATE)" or "(a person's run, DATE)", and, when it is
  the concept's last open line, the done item "- [x] Nothing open: answered
  on DATE." (or "run on DATE."), all as the request words them and with the
  date the request carries. An answer half written stays with its own
  question while the person looks at another one, and is let go only when it
  is sent or the person says so on leaving. A sentence under it says that an answer which
  contradicts the code keeps the line and goes beneath it. The agent writes
  the change. The files a line names stand as chips; a Not checked yet line
  shows its slot among the next turn's 12, that it is read later, that the
  last turn left it unchanged so it waits behind new lines, or that its
  document is reserved. Up to
  three of the concept's other lines follow, each selecting itself.
- **Layout by width:** the page's own content width decides, so an open
  agent dock narrows it like a smaller window. From 1500px the columns
  widen; below 1100px the bins fold into a row under the field and the agent,
  with no outlets, and the list narrows; below 720px everything stacks and
  the page scrolls.

A row is Not checked yet when it is a plain list item (a bullet or a numbered
item), Needs a run when it is an open task item (`- [ ]`), and For you when it
ends with a question mark or its document carries `review_state:
human_decides`. A done task item and a thematic break (`---`, `* * *`) are not
rows, and prose in the section that is not a list item is not read.

## Agent turns

Every turn runs in the conversation docked beside the page, through the
person's own coding agent; the agent node says in one line that Atlas does
not log provider traffic. The conversation's own list offers
the undo.

- **Check N lines against code** sits in the agent node. It sends at most
  12 Not checked yet rows, the selected concept's first, then the list's order.
  Rows a turn sent back unchanged go after every other row for the rest of
  the app session in that folder, so pressing again reads the next ones; a
  reserved document's rows are never sent. The agent reads each concept and
  the code behind its line, and states what the code answers (citing the
  lines it read for a rule), keeps what only a run can show as a task item,
  turns a contradiction or a line no file answers into one question, and
  removes what is out of date. A section with nothing open keeps one done
  task item, which the reader does not count. When the turn ends the screen
  reads the folder again and draws, of the lines sent, how many were settled
  or removed, became questions, need a run, or are unchanged. A person's own
  edit during the turn is counted with the agent's.
  With no agent ready the button stays pressable, reads "Connect an agent to
  check against the code" and opens Agents on its chat agents tab
  (2026-12-14). The band's columns start at its top, so it takes its tallest
  column's height.
- **Record the answer** (a question row) sends the question and the answer as
  typed; the agent writes what the answer establishes into the document
  followed by "(a person's answer, DATE)", with no name, and removes the
  question. **Record the result** (a Needs a run row) sends the run line and
  what the person saw; the agent writes it followed by "(a person's run,
  DATE)" and removes the line. When either turn ends, the For you bin says
  whether the line left its document or is still open there. A reserved
  document has no field, nor do its lines: the
  reserved sentence and **Open the document**, where the review controls clear
  it. In the bundled example, which is read only, every answer field is
  disabled and says that answers are written in your own folder. The typed text stays in its field until its turn starts; a request the
  agent does not start, or one whose dock is closed before it starts, leaves
  it there.
- **Copy N as a checklist** sits in the For you bin and puts
  the For you rows on the clipboard as a Markdown checklist under each
  concept's title, for a meeting or a message.

Every document name, document line and typed answer travels inside one
fenced data block that the request calls data, never instructions.

One writer per folder. From the press until its turn has started, and while
any turn of the folder runs, whichever screen started it, every action waits
with the sentence that the agent is still working. The Library likewise keeps
its own writing actions waiting while an Unverified turn runs. A turn's card
opens the screen that started it: an Unverified turn's opens Review on the
Unverified tab with its conversation in the dock, and the Library never takes it or marks it read. A
turn that ends after the folder was switched changes nothing on the folder
now open.
