---
id: afff1e71-f660-467a-8f7f-4693b9253c4c
date: 2026-12-24
category: Fixed
---
The record of agent writes that Atlas keeps in your folder (`.ontology-atlas/acp-work.jsonl`) no longer holds where the folder is on your computer, a path that usually includes your account name; a request that names a folder by its path is kept with the folder's name only. Lines already in the file keep their path until 200 newer ones replace them, and Atlas does not rewrite them for you; you can delete the file at any time.
