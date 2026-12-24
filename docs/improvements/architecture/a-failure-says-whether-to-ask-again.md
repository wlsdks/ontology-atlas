---
title: "A failed read says whether asking again can help"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "not measured; the page no longer keeps its own list of failures that pass"
---

# A failed read says whether asking again can help

## The problem

When a read failed, the page got a word such as `deadline-passed`. The page kept its own idea of which
words pass by themselves. A new word in Rust compiled, and the page then treated a short delay as an
end: it did not ask again.

## What we did

A failure now carries three things: its word, whose move it is, and when to ask again. The last is one
of never, after so many milliseconds, or ask the person. One place in Rust works it out
(`src-tauri/crates/act-door/src/failure.rs`), and the page acts on that alone. It compares no word. The words
themselves are now [a closed list](a-failure-without-a-sentence-is-refused.md) for each operation.

After ten seconds of short pauses in a row a read has failed, so nobody waits for ever.

## What it saved

Not measured. The test that began it: a late read whose word the page does not know is asked again.

## What we compared it with

Sending the word alone, as before. The rule then stays on the page, in a second copy. Throwing an error
was the other way: TypeScript does not know what a caught error is, so a forgotten case compiles.

## What it can miss, and when to go back

Two fields of the first design, details and a request number, were left out. No read had anything to
put in them, and no test could hold them.

One fault came to light on the way. When the message "session names off" was lost, Rust went on reading
the names while the page showed them as off. That choice is sent again now before the next ask. If the
page is hidden at that moment, names already read stay in memory until the person returns.

The falsifier in the design: if acts, which come later, change this answer, it was made too early.

## Where the idea came from

Our own design, slice S28b.

## Commits or pull requests

Pull request #5029 (`041d94fdf2`). Design: the S28 spec of 2026-12-24, "The failure object for reads" and
"Revisions".
