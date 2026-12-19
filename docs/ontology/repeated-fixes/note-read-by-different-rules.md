---
repeated_fixes_schema: repeated-fixes/v1
title: "Parts of Atlas read the same document by different rules"
fixes:
  - "71de804cabe0584db38ccb28369f87b3bd105531"
  - "defd36371f228f9b43164afe4fdd0158e989713d"
  - "ca2e38424e4e162cf4f7c79bd04cd24c8a750f9f"
  - "19b35b00292b4508e0a6d601c2e173aed5a468ce"
  - "a9acfaedc4e70534400482c19e05185c1160266e"
  - "a743d90fa3305b4b571b6b0690771acf582d4ed3"
  - "3fb9b8ac3c765487b394ef36c8a96fd5ea550490"
  - "ab4532a59ce2073e2753ec558005ef0a656cacc8"
  - "c1830515a85e9d08fb546d01ec706e693f44b19f"
---
## What went wrong
Each document starts with a small block of facts, such as its title and its kind. Several parts of Atlas read that block, each with its own rules. One part took a line for the title and another did not. So twelve ready-made automations showed the wrong title, and a repeated heading in the document's table of contents led nowhere.

The rules for which folders count also differed. A document could be on the Ontology map but hidden from the agent, or the agent could change one that Undo did not know about.

## Why nothing stopped it
Every part had tests, but each was tested against its own idea of the rules. A document on which two readers disagree was missing from the tests, so all were green.

There is now one table of example documents that both remaining readers must answer alike, and one shared rule for which folders count. The readers on the app's screens have gone. Small pieces of reading still appear for a special purpose, such as a check before a save, and four of these repairs were to such pieces. I found no check that refuses a new one.

## Each time
- 71de804cabe0584db38ccb28369f87b3bd105531 The table of contents and the page itself named headings differently, so a repeated, Japanese or Chinese heading could not be reached.
- defd36371f228f9b43164afe4fdd0158e989713d The app, the agent and Undo each had their own rule for which folders to read, so one could see a document that another could not.
- ca2e38424e4e162cf4f7c79bd04cd24c8a750f9f The repair that Atlas suggested for a missing quotation mark dropped an apostrophe, because it read quotation marks in its own way.
- 19b35b00292b4508e0a6d601c2e173aed5a468ce The check of older versions of a document understood only one way of writing a list, so some domains never got an answer.
- a9acfaedc4e70534400482c19e05185c1160266e Lines deeper in a document were taken for its title and kind, so twelve ready-made automations had a wrong title.
- a743d90fa3305b4b571b6b0690771acf582d4ed3 Removing one entry in the editor could take away the line below it, which the reader counts as a separate one.
- 3fb9b8ac3c765487b394ef36c8a96fd5ea550490 The app's screens and the rest of Atlas disagreed about where the block of facts begins and ends.
- ab4532a59ce2073e2753ec558005ef0a656cacc8 The check of a draft for the Library missed a fact written in quotation marks that every reader accepts.
- c1830515a85e9d08fb546d01ec706e693f44b19f The check before restoring an older version read the document's permanent number differently from the rest of Atlas, so a changed number could pass as unchanged.
