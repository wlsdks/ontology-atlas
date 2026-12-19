---
repeated_fixes_schema: repeated-fixes/v1
title: "A screen works in the test browser but fails in the Mac app, Safari or on an iPhone"
fixes:
  - "ac5d1539b04ffcdef52089b59a5564b65a96a484"
  - "e48cbeead7e8d14cae983b08d1e69151876d412e"
  - "363a08b477d934bbb64ea29df567f72dcc74e01d"
  - "610c2bc30de12c90c23cba7488380ce41000ecea"
  - "692106f5fbcccc7df1459f79ed426f7bec5f2a7b"
  - "e21cdf5c681baa2e278e7762c25b91961717fbd7"
  - "87c4e7276cc2793ed06f4491b94a2e6e9938545b"
  - "058e9681991dfa03d15b187592b9d30d7d9f63e7"
  - "99b76c16bd60a0ab2797881215a2f4bee78463d2"
  - "d76e4c3b9de3bc8b7e5e459aa38ae3546431b44b"
  - "860e31a847faba0355128a1d324792732a760179"
---
## What went wrong
The Mac app, Safari and iPhones draw pages with Apple's browser engine. The tests use the engine of Chrome. Where the two differ, a screen that passed every test was broken for the people who use the Mac app.

The most serious cases were in the document editor and the project editor: with unsaved text, Cancel and Back did nothing in the Mac app, because the question "discard changes?" never appeared. The main video on the download page was a black box on iPhones. Headers and icons blinked out for a moment when leaving a screen.

## Why nothing stopped it
Every browser test runs in the Chrome engine. I found no automatic run in Apple's engine for these screens. The Mac app has its own check that it starts and shows its screens, but I did not find it pressing Cancel with unsaved text or recording a change of screen.

The repairs added tests, but those also run in the Chrome engine. They check the cause that was found, not the result in the Mac app. Nothing refuses the built-in browser question that the Mac app does not show. No screen uses it today, but a new one could.

## Each time
- ac5d1539b04ffcdef52089b59a5564b65a96a484 On the analysis board, the line of the selected card showed through a card and vanished in the gap, only in the Mac app.
- e48cbeead7e8d14cae983b08d1e69151876d412e In Safari, pressing a choice list with the mouse did not give it the keyboard, so Escape closed the dialog around it.
- 363a08b477d934bbb64ea29df567f72dcc74e01d In the document editor of the Mac app, closing with unsaved changes never showed its question; Atlas now asks in a window of its own.
- 610c2bc30de12c90c23cba7488380ce41000ecea In the project editor of the Mac app, Cancel and Back did nothing once there were unsaved changes.
- 692106f5fbcccc7df1459f79ed426f7bec5f2a7b In the Mac app, the page header and the icons disappeared for a moment when leaving a screen that scrolls.
- e21cdf5c681baa2e278e7762c25b91961717fbd7 On iPhones the video at the top of the download page stayed black, because the phone chose a version it cannot play.
- 87c4e7276cc2793ed06f4491b94a2e6e9938545b In the Mac app, an option in the list of domains or relations could not be chosen with the mouse.
- 058e9681991dfa03d15b187592b9d30d7d9f63e7 In the Mac app, a reading started while the window was behind another one did not begin until the window came forward.
- 99b76c16bd60a0ab2797881215a2f4bee78463d2 In the Mac app, a second press on the folder name closed the folder list and opened it again at once.
- d76e4c3b9de3bc8b7e5e459aa38ae3546431b44b In the Mac app, the Tab key stayed on the first button of a dialog.
- 860e31a847faba0355128a1d324792732a760179 In the Mac app, Rename and Delete in the map's panel could not be reached with the keyboard.
