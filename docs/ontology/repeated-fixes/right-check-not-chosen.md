---
repeated_fixes_schema: repeated-fixes/v1
title: "A change is merged because the check that would have caught it was not chosen"
fixes:
  - "821f75d5551b8a18279055519501ac76a6125f1d"
  - "3f9fafb32cd5846c1c3a7b7427e5125adab57579"
  - "3448e065fb5f0152f42141da04fef7320a5b35de"
  - "73ffa00c27005a7a9126ba377469ca3f39c372e5"
  - "04a2e73baf0b11437347ad7345061ed022d13693"
  - "a0715d9c740edfdfe637e27a25d4ba89593da2e2"
  - "fbc782c9d743e8dab7beebd2d5e81590453728ec"
  - "b9b6774d9efcc35c25ab1fd04f4d7c7f8222fbc3"
  - "5278f280ca98ca6c534eec5aa0985cfb1b871f3c"
  - "121bebc96a209045b7d366e04c2eac8952f76436"
  - "c8654ff02761a090add02bc334a1fe38e42196c2"
  - "a78ef2f660f931fa7e13bcf7333c3f6db50c7826"
  - "98103747cca9ea838332953d866a5b34deb54dde"
  - "f7adc98f2dd7ae4ed64e9ecec292daef33b3abd9"
---
## What went wrong
To save time, each change runs only the checks that seem to belong to it. The list of which check belongs to which change had holes. A fault went in with every chosen check green and showed up only later, when everything was run.

Those who met it are the people who build Atlas, and through them everyone who got the faulty version. Twice the main branch stayed broken until someone looked: the command line tool's report no longer matched its test, and an agent's first instructions no longer pointed to the guide about safe writing.

## Why nothing stopped it
This group is itself the reason why other checks did not run. The right checks existed. The list was written by hand, by folder and file name, so a check that uses a file from another folder was not linked to it.

Since October, the choice also follows which files really use each other. That covers tests that load a file directly. It does not cover checks that read a whole folder, start another program or compare two products; those still depend on the list kept by hand. A full run after each merge finds the rest, but only when the change is already in.

## Each time
- 821f75d5551b8a18279055519501ac76a6125f1d Changing a helper script did not suggest the tests that use it unless someone had listed the pair.
- 3f9fafb32cd5846c1c3a7b7427e5125adab57579 A comment that pointed to a missing document passed the quick checks and failed only later.
- 3448e065fb5f0152f42141da04fef7320a5b35de Some browser tests ran before no merge at all when the change also touched a file that the list did not name.
- 73ffa00c27005a7a9126ba377469ca3f39c372e5 Changes to the Library's picture ran two of its four browser tests, or none.
- 04a2e73baf0b11437347ad7345061ed022d13693 Nearly 200 rule checks were not run when a file they depend on changed.
- a0715d9c740edfdfe637e27a25d4ba89593da2e2 A change to the repository survey broke the command line tool's report, whose tests ran only when the command line tool itself changed.
- fbc782c9d743e8dab7beebd2d5e81590453728ec Shortened first instructions for agents lost the pointer to the safe-writing guide, and no quick check was linked to that text.
- b9b6774d9efcc35c25ab1fd04f4d7c7f8222fbc3 Changing where a concept points in the code ran no server checks, so a wrong pointer failed only after the merge.
- 5278f280ca98ca6c534eec5aa0985cfb1b871f3c A change that was one part of a larger one skipped the type check, so its error showed only after three more parts had been merged.
- 121bebc96a209045b7d366e04c2eac8952f76436 Changes to the Korean sample folder ran neither the rebuild nor the check of its words.
- c8654ff02761a090add02bc334a1fe38e42196c2 A change to one part of the app's inner code compiled its tests but did not run them, so failures showed only on the shared computers.
- a78ef2f660f931fa7e13bcf7333c3f6db50c7826 A new dependency between parts of the inner code failed only on the shared computers, twice.
- 98103747cca9ea838332953d866a5b34deb54dde Deleting a file did not suggest the check for concepts that still point to it.
- f7adc98f2dd7ae4ed64e9ecec292daef33b3abd9 A change to a shared table of examples ran only one of the two test sets that read it.
