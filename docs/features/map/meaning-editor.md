---
title: Building the ontology by hand on the map
doc_type: feature
status: current
area: map
routes: [/topology]
---

# Building the ontology by hand on the map

A person builds and corrects the ontology in place on `/topology`. Every manual
write lands at once and answers with a toast that names it and offers **Undo**;
there is no review step before a manual write. Agent writes keep their
permission card (below).

### Creating concepts

- The create card (`src/views/home/ui/create/CreateNodeForm.tsx`) sits at the
  map's right inset, where the concept panel sits, with no scrim: the map and
  the concept list stay usable. It opens from `N` (when no field has focus), a
  right-click on empty canvas, the **+** in the concept list's header, the
  empty state's one create door, the panel's **Add a concept inside** and
  `?workbench=create`.
- Fields, in order: the name in the screen language (focused); the kind as four
  chips with one sentence that changes per kind; where it goes, only for a
  capability or element, prefilled from the selection and changeable by
  searching; the field opens its list on focus; an optional one-sentence
  description, written as the body's first paragraph; the other language's
  name last. A same-kind concept with a near-identical name is named, with
  **Open it**.
- The card starts on Project in a folder without one, on Domain when the person
  came for a domain, on Capability from a selected domain, and on Component from
  a selected capability, which then lists the new component as its own.
- `Enter` writes the file, closes the card, selects the new concept and eases
  the camera to it. `⌘/Ctrl+Enter` writes it and keeps the card open with the
  same kind and place, the name cleared. `Esc` closes it.
- Words typed into the card stay for the app's run, per folder: closing the card,
  another screen or another folder keeps them for its next opening, and quitting
  asks before they go.
- Each open group in the concept list ends in a quiet add row: a project's
  **Add a domain**, a domain's **Add a capability** and **Add an element**.
  Pressing one turns it into a name field; `Enter` creates the concept in that
  group and leaves the field ready for the next; `Esc` ends it. The rows hide
  while the list is filtered or a lens narrows it.
- A right-click places nothing: the map lays concepts out by force, so the new
  concept appears where the layout puts it.

### Relations (`?workbench=edit`)

- **Edit relations** swaps the concept panel, at the same anchor, into
  `MeaningEditorPanel`. Its fixed header reads **Edit relations**, then the concept,
  what it is inside and how many relations it has. The concept list stays as it was, so the
  toolbar does not move. Below, one line per relation says it as a
  sentence, first those the concept's document declares (`Depends on Orders`),
  then those other documents declare toward it (`Billing depends on this`).
  Command K opens the search from here too.
- Pressing a line opens that one relation: its type, the other concept, the
  reason, **Remove**, **Cancel** and **Save relation**. Remove acts at once and
  its toast offers **Undo**. A relation another document declares is edited in,
  and removed from, that document, and the header says which.
- **Add a relation** opens the same form empty; a concept without relations
  starts on it. It offers only the relations the kind allows (contains for a
  project, domain or capability; is a kind of for a domain, capability or
  element). The list of concepts stays open until one is chosen; it matches the
  title or any `display_<locale>` and shows each match's kind and domain. A
  dependency requires its reason, asked as what breaks here when that one
  changes. The reason field grows to eight rows, then scrolls (`maxRows={8}`).
- `Esc` leaves the form for the list, then the list for the concept panel. A
  reason not yet saved stays with its line, marked **Not saved**, while the
  editor is open; leaving the editor with one asks first.
- The map draws a dashed directional preview between the live endpoints while
  the draft has a target. It never enters the force graph. `Enter` writes.
- A map edge whose line lives in the other end's document opens that
  document's relations; **needs a folder** answers only when no folder is open.
- A relation written by hand uses the key and value shape the MCP writer
  (`add_relations`, `src-tauri/crates/vault-edit/src/relation_keys.rs`) uses for the same
  relation between the same kinds: `dependencies:` (a `depends_on:` list is
  folded into it), `relates:`, the typed `domains:`/`capabilities:`/
  `elements:` list where the kinds fit and `contains:` otherwise, references
  sorted and de-duplicated, an emptied scaffold list kept as `[]`, and the
  reason in `relation_notes:` under the target's slug. `is_a` is written as
  `broader:`, which the MCP writer does not write.

### Changing and taking back

- The panel's **Edit** menu renames the concept in the name's place, edits its
  description in one step, and deletes it. A rename changes the name shown in
  the screen language (`display_<locale>` when the file has one, else
  `title`), moves `title` with it when both spelled the same name, and renames
  the title heading; slug and uid stay. The description is `description:` when
  the file keeps one, else the paragraph under the title heading
  (`src-tauri/crates/vault-edit/src/editor_description.rs`). Delete first names
  every document that names the concept and says it stays on the map as a name
  while they do; the list and the panel then mark it as having no document.
- Create, relation add, change and remove, rename, description and delete each
  answer with a toast and **Undo**
  (`src/views/home/model/authoring/use-manual-write-undo.ts`). Undo restores the
  file's bytes from before the write (a created file is removed, a deleted one
  comes back), only for the most recent write, and refuses in one sentence when
  the file changed on disk since. The toast stays ten seconds; after it is gone
  `⌘Z` on the map (outside a text field) takes the same write back, and the
  shortcut sheet lists it. Pressed while an edit is still being written, from its
  Enter on, it waits for that edit and takes that one back, never the one before.
  A deleted concept is chosen again once it is back. The last write is remembered while the app runs, so
  this also works after looking at another screen. Undo writes nothing once another folder is open. It
  reads and writes through the folder's own handle, as the edit did.

### Changes made outside

- A change another program makes answers with a neutral notice that says it
  changed outside; one changed document has **Open document**. The app's own
  writes, those of the Git screen included, raise no such notice. A document has
  one notice, a later truth in place of the earlier one, and none while it is
  open: its panel or page says it. Such news waits while a notice offers **Undo**.
- A form compares each field with the text it opened, not with a time. When the
  file says something else since, nothing is saved: the row under the field
  offers the file's new text or saving the words typed. An untouched field is
  never written, so an unrelated outside edit stays and asks nothing.
- A document renamed or moved outside is followed to its new file, by its `uid`
  or, without one, by its title and time together, and the notice names the file.
- When the open concept's document is deleted outside, a warning names
  it, and the text being typed stays in its field with its panel. An open full
  detail stays too, with the title, path and last text, and says that the file is
  gone. When the file
  is still in the folder but no longer reads as a concept (the block at its top
  stopped closing), the warning says that instead and offers **Open document**;
  the panel of a concept other documents still name says the same and opens the
  file, and does not offer to make one.
- When the open folder itself is moved, a line under every screen says so within
  about five seconds, offers another look or another folder, and leaves once the
  folder is back (`src/app/providers/FolderGoneNotice.tsx`).

### Agent writes

- ACP keeps read tools frictionless. Every Atlas write tool pauses the same
  conversation on a typed change card, hides `allow_always`, and resumes only on
  `allow_once`; rejection is `reject_once`. The tool-mode policy is checked
  against the generated `tools/list` surface so a new tool fails closed as a
  write.
- Batch writers preserve and display every requested row in protocol order. The
  review accordion selects one exact item at a time for the map preview, while
  allow/reject applies to the whole batch; the first item is never used as a
  stand-in for hidden rows.
- `/ontology/studio` and `/ontology/edit` remain only as compatibility addresses.
  `node/mode/edit/via/review` are translated to `p/workbench/edit` on `/topology`.
