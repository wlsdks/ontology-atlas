---
title: Unknowns
doc_type: feature
status: current
area: map
routes: [/unknowns]
---

# Unknowns

Unknowns is the rail destination for what the open folder's concept
documents record as not known: the lines in each document's Uncertainty
section (or Open questions, Unknowns, Not checked, Confidence). It sits
directly after Wiki on the rail, with a question mark in a circle, and
`g q` goes to it. The plan and its acceptance criteria live in
[the spec](../specs/2026-12-04-unknowns-destination.md); this page
describes what ships.

## Where it appears

- The rail shows it for a folder that has a map, and for an empty folder or
  none, as it does every destination. A folder holding only wiki pages leaves
  it off, since it reads concept documents.
- The rail row counts the rows that are for a person, from a read that
  returns the counts alone. The count is read after the first paint, and again
  only when the folder changes on disk or an Unknowns turn ends. While a
  settle or answer turn runs, the row shows the running ring.
- It is not one of the destinations the installed app keeps before a folder
  is open (Wiki, Agents, Changes, Workshop), and not on the bottom bar below
  `lg`.
- A plain browser opens no folder, so at this address it shows the page that
  says the app is needed, as every app address does.

## What the page shows

- **No folder open:** the open-a-folder stage, titled with the page's lede.
- **Reading the folder:** the shared wait, only on the first read; a later
  read keeps the screen as it was until the answer arrives.
- **No rows:** a stage saying the documents record nothing unknown, and that
  a line appears when a concept document lists it under Uncertainty.
- **The folder could not be read:** a stage saying so, with **Read again**. A
  failed read is never shown as no rows; a later read that fails keeps the
  rows already on screen.
- **Rows:** the page fills the window, and each column scrolls inside it.
  The title bar counts every line and the concepts holding them. Three steps
  read as one path: **Not read yet**, a line saying the agent reads the code,
  then **Needs a run** and **For you** where it ends. Each step gives its
  count, one sentence on what its lines are, and the action that works on
  them, with the sentence saying what that action does. Pressing a step
  selects its first line in the list, or the line last picked there; For you
  is selected on arrival when it has rows, else Not read yet.
- **The list** holds every line in one place, in three sections (For you,
  Needs a run, Not read yet), each headed by how many lines and concepts it
  holds, and within each the lines grouped under each concept's title with
  that concept's count. It is one tab stop; Up and Down move the selection
  across sections. Only the concepts in view are drawn.
- **The detail** shows the selected line in full and what happens to it
  next: for a Not read yet line, whether the next check reads it, reads it
  later, waits because the last check left it unchanged, or skips it because
  the document is reserved; for a Needs a run line, a field for what the run
  showed; for a question, the answer field, saying where the answer is
  written. The field stays in view at the column's foot while the line above
  it is long. Beside or below it: the concept's kind and domain, **Show on
  the map**, **Open the document**, the files the line names, and the
  concept's other lines, each of which selects itself.
- **Layout by width:** from 72rem of page width the steps stand as a column
  on the left, the path running down it, with the concepts that hold the most
  lines under them (each a way into its first line), beside the list and the
  detail. Between 44rem and 72rem the steps form a strip above the list and
  the detail. Narrower, everything stacks and the page scrolls.
- A line counts the documents the reader could not read, when there are any.

A row is Not read yet when it is a plain list item (a bullet or a numbered
item), Needs a run when it is an open task item (`- [ ]`), and For you when it
ends with a question mark or its document carries `review_state:
human_decides`. A done task item and a thematic break (`---`, `* * *`) are not
rows, and prose in the section that is not a list item is not read.

## Agent turns

Every turn runs in the conversation docked beside the page, through the
person's own coding agent; the sentence under the action says what leaves
the computer, in the words the Wiki uses. The conversation's own list offers
the undo.

- **Check the next N lines against the code** sits in the Not read yet
  step, with the sentence that the coding agent reads the code behind each
  line and rewrites the line in its document, and the provider sentence. It
  sends at most 12 Not read yet rows, the selected concept's first, then the
  list's order. Rows a turn sent back unchanged go
  after every other row for the rest of the app session in that folder, so
  pressing again reads the next ones; a reserved document's rows are never
  sent. When none can be sent, the step says the lines left are in reserved
  documents. The agent reads each concept and
  the code behind its line, and states what the code answers (citing the
  lines it read for a rule), keeps what only a run can show as a task item,
  turns a contradiction or a line no file answers into one question, and
  removes what is out of date. A section with nothing open keeps one done
  task item, which the reader does not count. When the turn ends the screen
  reads the folder again and says under the step, of the lines sent, how
  many were settled or removed, became questions, need a run, or are
  unchanged. A person's own edit during the turn is counted with the agent's.
  While a turn runs, the path between the steps shows the work.
- **Record the answer** (a question row) sends the question and the answer as
  typed; the agent writes what the answer establishes into the document
  followed by "(a person's answer, DATE)", with no name, and removes the
  question. **Record the result** (a Needs a run row) sends the run line and
  what the person saw; the agent writes it followed by "(a person's run,
  DATE)" and removes the line. When either turn ends, the For you step says
  whether the line left its document or is still open there. A reserved
  document has no field, nor do its lines: the
  reserved sentence and **Open the document**, where the review controls clear
  it. The typed text stays in its field until its turn starts; a request the
  agent does not start, or one whose dock is closed before it starts, leaves
  it there.
- **Copy the N questions as a checklist** sits in the For you step and puts
  the For you rows on the clipboard as a Markdown checklist under each
  concept's title, for a meeting or a message.

Every document name, document line and typed answer travels inside one
fenced data block that the request calls data, never instructions.

One writer per folder. From the press until its turn has started, and while
any turn of the folder runs, whichever screen started it, every action waits
with the sentence that the agent is still working. The Library likewise keeps
its own writing actions waiting while an Unknowns turn runs. A turn's card
opens the screen that started it: an Unknowns turn's opens Unknowns with its
conversation in the dock, and the Library never takes it or marks it read. A
turn that ends after the folder was switched changes nothing on the folder
now open.
