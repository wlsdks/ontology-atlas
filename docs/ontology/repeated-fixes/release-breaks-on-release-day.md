---
repeated_fixes_schema: repeated-fixes/v1
title: "A release stops half way because a step is tried for the first time on release day"
fixes:
  - "66df790dfff09941eb53b61d122f8d7a9ee4786c"
  - "6f95f1bd5f232b185ff524ff1bfb727055aa7a8e"
  - "2db9d321e0990bd796b04b294a1ec41942df71c4"
  - "78464e6c0ee504fe4cd958a49f947bac1813257d"
  - "e22817f0fc2bf354905ba9d15c69c56432554467"
  - "5a6d72712cb2f74351a2f8df266793c88e33c443"
  - "c7868ba7ddde3b9148ebc022ac32285f037aba01"
  - "6e216872dda9cea387183e44909fb0f7ac0bcfa7"
  - "35ff2cea47c6d53c2432001524d417a19c5e90b6"
  - "c63f3d55fb7e1a0d408361916989c9d6a64354c1"
  - "615151277515eb167ff5ccdb1f45e7661e4cf9c2"
  - "7f78bedcd59a91880fc699d8aee67039570bd1b3"
  - "fcaac4794b0dbf6f176adf96397faec04bc8afcb"
  - "cb5f68e1c05c6791a804de766a7d258777fca543"
  - "0fd1c5001e428086463107e9b64d79189b2a776f"
  - "fd3a99547ca22dd723565103324f18f5432a1710"
---
## What went wrong
Publishing a new version of the Mac and Windows apps has many steps. Several of them run only during a real release. When something around them changes, nobody learns about it until a release stops.

Four releases stopped this way in seven weeks: 1.6.0, 1.9.2 and 2.2.0 by their own records, and 1.5.0, as the times of its repairs show. Version 1.9.2 was never published and 1.9.3 had to be made. For people this means a fix arrives later. The broken steps did not harm an app that was already installed.

## Why nothing stopped it
There is a rehearsal that walks the release steps on the maintainer's own computer. It ends before the files are gathered and published, which is where 1.6.0 failed twice. It also runs on a computer with more memory and other settings than the one that does the release, so it could not show that the release computer ran out of memory or was no longer offered.

The tests for these steps used made-up folders that did not have the shape of the real ones. One check, that the packaged server answers like the source, ran only while building a release, although the fault came from ordinary changes. I found no regular trial of the whole release outside release day.

## Each time
- 66df790dfff09941eb53b61d122f8d7a9ee4786c Building the app's pages needed more memory than the release computer gave it.
- 6f95f1bd5f232b185ff524ff1bfb727055aa7a8e The same memory limit stopped the second build, which the first repair had missed.
- 2db9d321e0990bd796b04b294a1ec41942df71c4 After the Intel version was dropped, the one remaining Mac file landed in another folder and the update list could not find it.
- 78464e6c0ee504fe4cd958a49f947bac1813257d The next step still looked in the old folder, so the draft release had no Mac app.
- e22817f0fc2bf354905ba9d15c69c56432554467 The check of the live download page reported missing text that was there, because the words were split by styling.
- 5a6d72712cb2f74351a2f8df266793c88e33c443 The release of 1.9.2 was cancelled because it asked for a kind of computer that is no longer offered.
- c7868ba7ddde3b9148ebc022ac32285f037aba01 The disk image for 2.2.0 was made too small for the app, after signing had already succeeded.
- 6e216872dda9cea387183e44909fb0f7ac0bcfa7 The packaged server listed things in another order than the source, so the release check refused every build.
- 35ff2cea47c6d53c2432001524d417a19c5e90b6 The release of 2.3.0 was cancelled, because the time allowed for building was measured when the app was smaller.
- c63f3d55fb7e1a0d408361916989c9d6a64354c1 The public list of MCP servers kept offering an old version for many releases, because nothing compared the two version numbers.
- 615151277515eb167ff5ccdb1f45e7661e4cf9c2 The check before a release failed on a computer that had the needed Python under another name.
- 7f78bedcd59a91880fc699d8aee67039570bd1b3 The second trial of 2.11.0 stopped, because the new Linux build lacked a folder.
- fcaac4794b0dbf6f176adf96397faec04bc8afcb The first two trials of 2.11.0 stopped, because the release waited for checks that nobody had started.
- cb5f68e1c05c6791a804de766a7d258777fca543 The third trial of 2.11.0 stopped without a message, because a Linux tool reports failure even when it has worked.
- 0fd1c5001e428086463107e9b64d79189b2a776f The fourth trial of 2.11.0 stopped, because packing for Linux had damaged the MCP tool server.
- fd3a99547ca22dd723565103324f18f5432a1710 In the fifth trial of 2.11.0 a slow computer ran out of its 12 minutes, and the Linux packages were skipped.
