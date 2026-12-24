---
id: 96f0f206-bf8e-4d7c-b00e-16fe5c1d0da2
date: 2026-12-24
---
## 2026-12-24 — How a sent request ended is a line of its own in the transfer log

**Why**: `.ontology-atlas/llm-audit.jsonl` is a file people keep in Git. Until now the outcome was written into the request's own line, the last one, so the log was held from before a send until its answer, a second request on the folder was refused with `audit-log-busy`, and a crash while the line was rewritten could lose a request that had left.
**Prior**: 2026-08-17 (52) stands: no link is followed, and a log that cannot be opened safely blocks the send.
**Decision**: a request's line gains `id`. Its end is one appended line, `{"v":1,"at","closes":"<id>","outcome","httpStatus","responseChars","durationMs"}`, and nothing already in the file changes. `v` stays 1. The two lines of an embedding or download run stay as they were, tied by their `run`. The lock is held for one line, not through the send. Release 2.17.13 and older, run on the shared fixture, show every request once and in the count, but one written by a newer build always reads "Outcome not recorded", also when it was refused or failed; they pass over the end line, which has no `provider`, without a word and without giving it a place in the list. They show runs and their own lines as before. This build reads every older line as before, and tells an end whose request is not in the file as a line it cannot read. No request is hidden from either.
**Dissent**: an older Atlas says less of a request than it did, and a person reading the file by eye must join two lines. Raising `v` would hide each request from an older Atlas without a word, which is worse.
**Falsifier**: a request that left is in the file and in neither the rows, the count nor the unread lines of a supported release; or people report that an older Atlas's "Outcome not recorded" misled them.
**Owner**: Stark
