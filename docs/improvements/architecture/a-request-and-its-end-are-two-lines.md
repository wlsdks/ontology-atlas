---
title: "A request to a model and its end are two lines of the log"
doc_type: improvement
status: current
area: desktop
date: 2026-12-24
result: "not measured; a second request of a folder is no longer refused while the first one runs"
---

# A request to a model and its end are two lines of the log

## The problem

Atlas writes a line before it sends anything to a language model, and the outcome used to go into that
same line. So the log was held from the send until the answer. A second request on the folder was refused
as "busy", and a crash while the line was changed could lose a request that had left.

## What we did

A request's line now has an id. Its end is a new line that names the id, and nothing already in the file
changes. The log is held for one line at a time, so whoever comes second waits a moment. The reader puts
the two together (`src-tauri/crates/vault-records`), also when a merge in Git has put the end first.

## What it saved

Not measured. Tests hold two requests at once, a cut line, and the log read by the last release's own
reader, kept word for word.

## What we compared it with

A higher format number for the new lines. An older Atlas would then hide each request without a word. As
it is, it shows every request and says "Outcome not recorded", also for one that was refused. We took
that.

## What it can miss, and when to go back

The first version reused old failures for an end that could not be written. Their sentences say that
nothing was sent, though the request had left. The end now has a failure of its own, which says that it
may already have been sent.

A power cut in the middle of a line can still cost an older Atlas its next request. Go back if people say
that "Outcome not recorded" misled them, or if a request in the file is in no count.

The build with the new reader must not be released without this one: it would count every end as damaged.

## Where the idea came from

Our own design. It finishes [the log that says what it cannot show](a-log-says-what-it-cannot-show.md).

## Commits or pull requests

`24d0e37acf`, `052401602c`, `47b96a98c2`, `a94b42b063`, on a branch for the next pull request when this was written. The format: decision `96f0f206`. Slice
S28e.
