---
id: d5cad71f-1630-48c9-a497-e977d5562141
date: 2026-12-24
category: Fixed
---
A meaning decision accepted in the agent chat now keeps what became of the write: whether it was allowed, whether it finished and whether the file holds the accepted text. Since v1.2.4 this never worked: the chat said that the latest result could not be saved, and the decision stayed unverified in `.ontology-atlas/meaning-transitions/`. Claude Code does not say how its write was approved, so its completed write is kept as partly verified, with the permission unknown. Decisions already saved stay as they are.
