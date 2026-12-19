---
repeated_fixes_schema: repeated-fixes/v1
title: "After a press, the keyboard loses its place on the screen"
fixes:
  - "e02d29a0f48d66296635b8daf13dbfdcb9908d5d"
  - "683288a859559de02a8501b8e097b8db47b10d34"
  - "e2f4df55da256f6f74bda4996158747fcaf8d4cb"
  - "ce3f458b1e6c0474bbaf84f12815f9e4182430c6"
  - "02ffcd5830fbcb6c6e2938a42d2b1158dddd17c4"
  - "3ee9f0ca1ebaed359914615f87c0ae1ed91bd89a"
  - "345f122268fff5e42915d9d3134ad2f20b70667a"
---
## What went wrong
People who work with the keyboard press a button, and the button or its row then disappears. The keyboard's place should go to the next sensible spot. Instead it fell back to the top of the window, or stayed on the place they had left, and they had to walk through the whole screen again.

It happened in the list of folders, the Library workspace, Automations and the Harness screen. People who use a screen reader are hit hardest, because they do not see where they are.

## Why nothing stopped it
Each screen decides for itself where the keyboard goes, and it often did so at the wrong moment: before the old row was gone or before the new part was there. On a fast computer it mostly worked, so some tests failed only now and then.

Six of the seven repairs changed or added a test for their own screen; the one for Automations did not. I found no check that presses every button that removes itself and asks where the keyboard is afterwards.

## Each time
- e02d29a0f48d66296635b8daf13dbfdcb9908d5d Opening the map right after another screen left the keyboard on the link in the side bar.
- 683288a859559de02a8501b8e097b8db47b10d34 After Undo in an automation's results, the keyboard fell to the top of the page.
- e2f4df55da256f6f74bda4996158747fcaf8d4cb Removing the last missing folder from the list sent the keyboard to the top of the page.
- ce3f458b1e6c0474bbaf84f12815f9e4182430c6 With two missing folders, the keyboard moved before the removed one had gone, and then lost its place.
- 02ffcd5830fbcb6c6e2938a42d2b1158dddd17c4 The same happened when a folder was removed from the recent list while that list was still filling.
- 3ee9f0ca1ebaed359914615f87c0ae1ed91bd89a Switching between Wiki and Sources in the Library sent the keyboard to the top of the window.
- 345f122268fff5e42915d9d3134ad2f20b70667a Apply, Undo, Skip and Restore in the Harness screen dropped the keyboard's place.
