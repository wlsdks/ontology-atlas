---
id: 8288f048-aaf3-4a6f-a169-ad94eac641c1
date: 2026-12-19
category: Fixed
---
A save, a rename, a deletion or an Undo no longer replaces words written meanwhile. When an agent, an editor or a sync service changed the file after Atlas read it, Atlas leaves the file as it is and says so. This now also holds for renaming and moving a concept, deleting a project, resetting the concepts, undoing a new wiki page or a filed answer, the wiki log, the connector list, and discarding or restoring a document on the Git page. The Undo of a wiki page you already edited keeps the page.
