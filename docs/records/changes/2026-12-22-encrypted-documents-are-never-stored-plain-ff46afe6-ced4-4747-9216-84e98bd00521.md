---
id: ff46afe6-ced4-4747-9216-84e98bd00521
date: 2026-12-22
category: Fixed
---
Atlas no longer stores the plain text of a document that a repository's own Git settings encrypt. Commit, Restore, Discard and Pull now refuse such a document by name and change nothing, and the Git screen no longer calls an unedited one changed.
