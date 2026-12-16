---
id: 22a57599-a810-499f-b7e6-b990d07a9462
date: 2026-12-16
category: Fixed
---
The map and every list now follow three changes they could miss until a later check or a reopen: files edited while the folder's watcher had failed appear at once instead of within a minute; two files that share a modified time, as files unpacked from one archive do, show their own content after they swap names; and the problem count in Settings includes the frontmatter lines Atlas could not read, so it is the same number the map gives. On Windows, and on a network or FAT drive, two files that share both their time and their size still look unchanged after a name swap until one of them is edited or the app is restarted.
