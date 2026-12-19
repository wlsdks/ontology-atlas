---
id: 7e54f6d9-388a-40b2-b080-f0f88d8ff0ce
date: 2026-12-19
---
## 2026-12-19 — The app saves an exported file itself, where the person says in the system's panel

**Why**: three buttons (a document as HTML, a Wiki report as Markdown, a conversation's answer as Markdown) used a browser download link. The app's window on macOS refuses one, so a press did nothing and said nothing.
**Prior**: `local-first.md`, "beyond it only the stores `surface-exceptions.md` names"; the picker commands that already open the system's panel (`pick_vault_directory`, `pick_source_files`). Extends both with one write outside the vault.
**Decision**: one Rust command, `save_text_file`, opens the save panel with a name the screen offers, writes the one text it was given to the place the person chose, whole or not at all, and answers the name only. The page never sends or learns a folder. These exports go through it and the screen says what it saved. The Linux rule that let a page's own file through the window's address check goes, since no link saves a file any more. Refused: turning on the webview's downloads (it picks the Downloads folder, asks nothing and tells the page nothing), writing exports into the vault without asking (the folder is Git-tracked knowledge, and a report may be a draft), the dialog and file-system plugins (they would give the page a general write).
**Dissent**: a system panel is one step more than a download that lands by itself.
**Falsifier**: a page can write to a place no person picked in the panel, or a second way to save an exported file appears beside the command.
**Owner**: Stark
