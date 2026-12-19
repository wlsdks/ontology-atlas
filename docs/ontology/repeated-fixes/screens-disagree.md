---
repeated_fixes_schema: repeated-fixes/v1
title: "Two screens give different answers about the same thing"
fixes:
  - "0f64f4159c82918ff630738e2155937f2fa701ed"
  - "532765fc06e093d05816b3e92e9721713b2124ce"
  - "ad47c62cda3a8d658f9a774d9e15e87af3d8170e"
  - "cc79999b111ef457f6568d99d6de4eba909139ff"
  - "9c12ffe7c092aed9cd790ea776ce4e83e38fe0a7"
  - "63d39751ba41c764dd885f01c4d1e6767c846c7a"
  - "db0588ff22079c87f67e5bcd7108aea11a69f4d6"
  - "8c3bdadb6ea713dd897e47d4eb0930cd9d9d3c98"
  - "4832712fa9abad27f8843d4b7c74bebd26e273d0"
  - "b1b6b6f240dda943ae12efdb1c03bc08eb02a7a5"
  - "3d94ffb36bf490f004ca32188d08b71271e16e56"
  - "9c1bb2bf48a16d0b3040d0a8dffe40e65a606dbf"
  - "3a79900403f21420d4b801d1a5de4ce3f690d092"
  - "957697c00352d170df6d021531a55fc679cec594"
  - "53c4450a1fa92d3177973383d8d95b5412d52615"
---
## What went wrong
The same folder showed different numbers depending on where a person looked. One folder of 99 items read as 98 in the concept list, 92 on its project row, 97 on the map and 99 in full detail. A project said 3 in the list and 16 on the Ontology map. The small panel said Payments "needs" Support while the map drew Support using Payments.

Nobody could tell which one was true, so people stop trusting all of them. It happened on the Ontology map, in the Library workspace and in the folder chooser.



## Why nothing stopped it
Each screen did its own counting with its own rule for what counts. Each screen's tests checked that screen against its own rule, so all of them passed. No test put two screens next to each other.

There is now one shared rule for counting concepts, and some pairs are compared, such as the selected concept's panel and the map. The shared rule does not protect a screen that does not use it: the folder chooser and the hexagon view were repaired only after the rule was written down. I found no check that refuses a new count made another way.

## Each time
- 0f64f4159c82918ff630738e2155937f2fa701ed In the Library, one line said 12 sources were waiting while the home screen said 10.
- 532765fc06e093d05816b3e92e9721713b2124ce A project showed 3 in the concept list and 16 on the map.
- ad47c62cda3a8d658f9a774d9e15e87af3d8170e One folder showed several different totals across the concept list, the map and full detail.
- cc79999b111ef457f6568d99d6de4eba909139ff The analysis headline could say 98 concepts while the map said 97, because it still counted documents.
- 9c12ffe7c092aed9cd790ea776ce4e83e38fe0a7 The hexagon view said "92 docs" where the other screens said 97 concepts.
- 63d39751ba41c764dd885f01c4d1e6767c846c7a The folder chooser and Settings still counted one more concept than the map.
- db0588ff22079c87f67e5bcd7108aea11a69f4d6 The panel that opens on a click named other partners, and other directions, than the map and full detail.
- 8c3bdadb6ea713dd897e47d4eb0930cd9d9d3c98 Selecting an element lit other relations on the map than the panel listed.
- 4832712fa9abad27f8843d4b7c74bebd26e273d0 The Library's recent list said "today" for pages that the list beside it dated to earlier days.
- b1b6b6f240dda943ae12efdb1c03bc08eb02a7a5 A domain showed 1 element on the map and 0 in its panel.
- 3d94ffb36bf490f004ca32188d08b71271e16e56 In the Harness screen, a cell counted files while the legend under it counted rules.
- 9c1bb2bf48a16d0b3040d0a8dffe40e65a606dbf The number on the Git button did not match the Git screen and never went away after a commit.
- 3a79900403f21420d4b801d1a5de4ce3f690d092 The Harness screen spoke of two guards on this computer above a list that showed one.
- 957697c00352d170df6d021531a55fc679cec594 Settings called all 126 documents concepts, while the map and the window one row above said 125.
- 53c4450a1fa92d3177973383d8d95b5412d52615 The picture beside the new-folder form named the first concepts in English, and the map then showed them in Korean.
