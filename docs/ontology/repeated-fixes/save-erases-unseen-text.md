---
repeated_fixes_schema: repeated-fixes/v1
title: "A save or an agent's change erases text that nobody was shown"
fixes:
  - "54c2b4d23cfc3439354f2308cc1c184d945bd581"
  - "ee12ecdf3981b58284778540de8b7158584a3aa8"
  - "976d3bc55a5a2f32c90257c93cabe425674434e3"
  - "f20a6d4aa53520bde71831e88e5d04fd215e6ac5"
  - "a6b6a3239ec78767dc974d37944d4cac816546ac"
  - "0a8b706a5000d6daeacad0ebddec846862a1f5b2"
  - "464c67a88efb0965e0a7f04641127fc465756673"
  - "a84c7151f365994464729d9ae8edea563c548385"
  - "e65206ca677441d6fcb37ad7ee118104218d5f3e"
---
## What went wrong
A person or an agent changes one thing in a document, and Atlas writes the document back with other text missing. The answer says that everything went well. It happened to comments, to notes of several lines, to the rest of a description after its first sentence, and to the end of a very long text.

This is the worst group, because people's own words are lost and nothing says so. It is in the MCP tool server, in the project page and in the Ontology map's panel. Documents saved in an old Korean text format lost all their Korean letters.

## Why nothing stopped it
Atlas first reads a document into a simpler form, and some things have no place in that form: comments, notes of several lines, text past a limit. What was shown was then written back as if it were the whole. The same thinking was behind each case, on the screens and in the server.

The tests used documents without such things and checked that the wanted change was there. They did not check that everything else was still there. Each repair brought a test with the text that had been lost, and the tests of the server's writing part are chosen when that part changes. I found no general test that changes one thing in a rich document and compares every other line, for every way of writing.

## Each time
- 54c2b4d23cfc3439354f2308cc1c184d945bd581 A document in an older text format was written back with its letters replaced by question-mark signs, for example when a concept it named was renamed.
- ee12ecdf3981b58284778540de8b7158584a3aa8 The project page opened a description for editing with only its first sentence, so saving erased all the others.
- 976d3bc55a5a2f32c90257c93cabe425674434e3 The map's panel said a concept with a long first paragraph had no definition, and what was typed there replaced the paragraph.
- f20a6d4aa53520bde71831e88e5d04fd215e6ac5 Changing a title from the MCP tool server could instead overwrite or delete lines deeper in the document that had the same name.
- a6b6a3239ec78767dc974d37944d4cac816546ac A value with several levels was written as meaningless text while the answer said it had worked.
- 0a8b706a5000d6daeacad0ebddec846862a1f5b2 A change could report success on a line that Atlas does not read, or delete the real one because of a look-alike deeper in the document.
- 464c67a88efb0965e0a7f04641127fc465756673 An agent that had been shown only the first part of a long text could replace all of it, and a person's note on a relation could be replaced without a word.
- a84c7151f365994464729d9ae8edea563c548385 Changing a list through the MCP tool server erased the comments and longer notes that stood inside it.
- e65206ca677441d6fcb37ad7ee118104218d5f3e Removing a relation moved the comment under it into another person's note, or dropped it without saying so.
