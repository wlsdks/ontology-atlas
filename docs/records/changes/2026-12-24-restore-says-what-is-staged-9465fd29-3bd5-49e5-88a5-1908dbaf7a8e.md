---
id: 9465fd29-3bd5-49e5-88a5-1908dbaf7a8e
date: 2026-12-24
category: Changed
---
When a document whose text was staged is restored on the Ontology tab of Git, or a staged file is discarded, Put back says that the text is back but no longer staged, and the result says so when Git was too busy to take it out of the staged changes. The list of files that can be put back calls a restore Restored, not Discarded. When Atlas ends in the middle of a restore or a discard, text that somebody writes into the file before Atlas opens again is no longer replaced by Put back, staged or not.
