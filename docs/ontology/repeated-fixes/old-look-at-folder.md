---
repeated_fixes_schema: repeated-fixes/v1
title: "Atlas acts on an old look at the folder or the folder list, and newer work loses"
fixes:
  - "16b1151dbe95d43a96270bf6042dc24302f13329"
  - "373cb971eed3c0891f9dda6d52e66c76cd16c1a6"
  - "0a006afa2eee4527eff7ca82f9518c358fb6bccb"
  - "ce210dfef4a881588528a1efd5827b77ae054d7f"
  - "45685c5cb3eaa73ff9451154b16ad37043f34cad"
  - "6854c44bc6f6b81016781d58a1c7750e4313e2b1"
  - "b007f4d690a2c246ad9ec79cbf8df419e0630305"
  - "529e20f51cd4fa3fa249c6fd30cff91a4f4578f0"
  - "2e06bb6af0f36179d9d79e5c383f5c02d72ff82e"
  - "deaa1add6affe1c3ea955a4780940219bd88fb11"
  - "77dfbe58fae20749b3c661034456108b63ab4bb6"
  - "d57bd978a8d19a69c83fec82cf0dfd69adc61392"
  - "91268e4b4a842dc4e42c038e2dc31c4f91312c4c"
  - "522bb06d516a7d26a57370718e204b3361357cb7"
---
## What went wrong
Atlas reads a person's folder, remembers what it saw, and a moment later acts on that memory. If something changed in between, the older picture wins. A starter file could be written over a file the person had just made outside Atlas. The folder that opens at launch could replace the one the person had just chosen. A folder's saved counts could vanish from the recent list.

The worst case loses text: the file made in between was replaced without a word. This is in the part the map calls Vault folder session, and the folder list is Recent vault reachability.

## Why nothing stopped it
The tests opened a folder, did one thing, and waited for it to finish. None of them changed a file, or chose another folder, while the first step was still running. So the tests passed, and the order that goes wrong was never tried.

Each repair added a test for its own case, and those tests now run when that code changes. Saving a document has a guard of its own: it compares the file's time with the one it read and refuses if they differ. There is still no general check that every other write looks at the folder again just before it writes, so a new kind of write can repeat this.

## Each time
- 16b1151dbe95d43a96270bf6042dc24302f13329 An answer that arrived late from an earlier folder could replace the folder the person had just opened.
- 373cb971eed3c0891f9dda6d52e66c76cd16c1a6 Two changes to the recent folder list at nearly the same time could undo each other, losing the counts or bringing back an old entry.
- 0a006afa2eee4527eff7ca82f9518c358fb6bccb Adding the starter files could write over a file made outside Atlas after the folder was read; Atlas now looks again before each file.
- ce210dfef4a881588528a1efd5827b77ae054d7f On Windows, a file changed without a new time kept its old words in the search and in the lists.
- 45685c5cb3eaa73ff9451154b16ad37043f34cad On some kinds of disks the same happened, because the time they report cannot be trusted.
- 6854c44bc6f6b81016781d58a1c7750e4313e2b1 The app could pair an old text with a newer time, so that a later save wrote over the newer text.
- b007f4d690a2c246ad9ec79cbf8df419e0630305 On the Organization map, a change or an Undo could write over an edit made in the same instant.
- 529e20f51cd4fa3fa249c6fd30cff91a4f4578f0 A save in the app could erase an agent's edit made in the same instant, because only the time was compared.
- 2e06bb6af0f36179d9d79e5c383f5c02d72ff82e Saving, typing on and saving again could erase what an agent had written in between.
- deaa1add6affe1c3ea955a4780940219bd88fb11 Creating a new file could empty one that had just appeared under the same name.
- 77dfbe58fae20749b3c661034456108b63ab4bb6 A change from the MCP tool server could erase a person's edit made in the same instant.
- d57bd978a8d19a69c83fec82cf0dfd69adc61392 An edit made between two looks at the file was taken for the expected text and erased.
- 91268e4b4a842dc4e42c038e2dc31c4f91312c4c Two documents with the same time that swapped names kept showing each other's text.
- 522bb06d516a7d26a57370718e204b3361357cb7 Two copies of the app on one folder could each drop what the other had written about automations.

## Since then
- 2026-12-19: The guard for saving a document no longer relies on the file's time. It now compares the text itself just before it writes, because the time alone missed edits made in the same instant. The same comparison was added to the writes from the MCP tool server and the Organization map.
