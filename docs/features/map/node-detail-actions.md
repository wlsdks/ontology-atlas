---
title: Node detail actions
doc_type: feature
status: current
area: map
routes: [/topology]
---

# Node detail actions

#### Node detail actions
- The detail panel opens on what a person needs before they rely on a concept,
  in one screen at 1512x949 and 1920x1080: a header, the definition, whether a
  person must settle something, and the two reach lists. Its root names the one
  emphasised thing in `data-panel-emphasis` (`none`, `judgment`,
  `open-document`, `project-source`); a calm concept has no
  filled control.
- The header is one meta line (kind, the direct owner, one time fact) and the
  name on up to two lines. A capability's owner is its domain and an element's
  is its capability; pressing it selects the owner. The time fact is the
  confirmation date while a person's confirmation still matches the file,
  else the changed label inside the recent window, else nothing.
- The definition shows as written, without a label, cut at six lines and
  opened in place by a press. A concept without one says so in a quiet line.
  When the document holds one the panel cannot read as a paragraph (a table
  or HTML runs into it, or it sits under a heading such as `## Summary`), the
  panel says nothing of it and offers no description edit; **Details** shows
  the document. The edit replaces exactly the paragraph the panel shows, and
  opens with the caret at its start, nothing selected.
- A judgment row stands between the header and the definition only when a
  fact holds, in this order: the document is marked for a person to decide
  (with its note, two lines), a confirmation the file has since outgrown, a
  confirmation whose file could not be read, connections without a recorded
  reason, then the edit conflict (**Open document**) and summary lines. The first fact is one row
  of the panel's row height: a warning icon, the sentence and its action
  (**Open document**; connections without a reason have none) as a quiet
  chip at the right edge, set off by a hairline, never a filled or bordered
  box. The rest open under a plain "+N more". A concept with no review mark
  shows no row and no review word. A project's source receipt sits below it,
  and its remedy is the project's filled action.
- Under the code of a capability one line leads on: **Why it is this way** opens its page of
  the Wiki, and **N tickets** the tickets about it (`../tickets.md`, finished ones too). An
  element, and a capability whose code no file names, has the tickets alone, at the left end
  of the panel's footer. No tickets, or a
  folder without Git, says nothing. Past 50, without leave to read them, or while old ones are
  still read, it says **Tickets** without a number. In both places the
  number moves nothing as it comes. It is counted only while the panel is open, and again once
  the tickets or the map changed.
- A question the open documents ask about the concept leads the panel: how many wait, and
  **Answer**, which opens that question's row in Needs you.
- The footer holds **Ask** in the installed app, the edit actions,
  **More** and a quiet **Details**. The panel covers the map's agent tile, so
  **Ask** is the one press from a concept to the agent: it opens the dock on
  Conversation with a first question seated, and sending stays manual. A menu
  holding one action is that action, named by it. In an open folder the
  **Edit** menu holds **Edit relations**, **Rename**, **Edit description** and
  **Delete** (a domain and a capability also **Create linked concept**); rename and description
  edit in place and save on `Enter`, delete first names what still points here
  and the concepts only this one holds, which stay on the map in nothing,
  and each write's toast offers **Undo** (`meaning-editor.md`). **More** starts with
  **Copy prompt**, then explore overlooked areas, the
  document and the realm. A project whose code check is current shows
  that status alone; **Copy prompt** stays in **More**. A menu opens directly above its trigger with their right edges
  aligned, on the app's raised menu surface with the popover shadow and a
  menu border, never past the panel's left padding.
- A right-click on a concept opens a menu with the same acts under the same
  names, and **Find a path**, which only the map starts. It stays whole inside
  the window at every text size. Escape on the delete question, a rename or a
  description returns the keyboard to the **Edit** menu.
- A document selection's footer is **More** and **Open document**, its one filled control.
- **Details** opens the concept in a centred sheet over the map. Its body stands
  at the left; at the right are its code locations, then its relations by group
  (what holds it, **Used by**, **Depends on**, contains, related: the panel's own words, and the relations the map
  counts, so neither a document about the concept nor one that only lists it has a row; the number beside a contained
  concept is all it holds, as the concept list counts it), a group longer than six rows
  showing five and **Show all (N)**, and **Edit relations on the map**. A narrow
  sheet puts them in one column, code locations first. Below stand the reach,
  which also counts the outgoing and incoming relations, the prompt for an agent
  and a project's source. **Edit body** ends in **Cancel** and **Save** under the
  text, in view while a long one is written; closing the sheet returns the
  keyboard to **Details**.
- **Link a code file** stands on the card of a capability or element whose document names no code, and in **Code location** of its details. It
  opens the system's file chooser in the folder the concept's code is compared with: the one connected for its project, else the repository around
  the map. The picked file's path under that folder is written as `path:` with **Undo**; the file is not opened. A file outside the folder, or whose
  name says it can hold keys or passwords, is refused where it was asked for. Without a folder that can be read the details offer to connect one, and
  the card says nothing. **Unlink** beside the file the document's own `path:` names takes it out, and once that file is gone **Link another file** replaces it. The
  details promise Review only where Git dates both the code and the map; elsewhere they say what is missing, and a file no commit can hold is
  linked with a notice that Review will not show it.
- **Escape** from **Show only what is inside** returns to where the person was: nothing chosen when nothing was.
- The relation-line guide is pull-only in the existing `?` shortcut sheet, with the open view's own line samples. The
  map corner no longer carries a persistent legend, and INDEX no longer repeats
  agent/growth/handoff controls below the tree.
