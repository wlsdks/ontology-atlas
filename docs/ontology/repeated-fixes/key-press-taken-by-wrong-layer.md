---
repeated_fixes_schema: repeated-fixes/v1
title: "Escape or a click goes to the wrong window, list or hint"
fixes:
  - "053a43e416c29691a3d92f8bfa05fde4122a7261"
  - "b04d2abb95fcef48da952e454f50ea2da24ed119"
  - "b0a1892481b5fb3385e49dc669010fa955a774cb"
  - "1aa822fbfa062a4ebfb3043fbc5aa704409ce052"
  - "a015a0d668e65533c00bf8409e5cec0115d5d2a7"
  - "2a962cad2fad2470dc1b1943625f3dda1ce5c0e5"
  - "33a9ae46f48fd21f91fcef1d832a6a8463e395a6"
  - "5f7ae564fb8e146fbbc2cd77ab710778ad48676c"
  - "1738aaaeb70a08769820883537aee8fd0b402499"
  - "d49d0093feec740948ef12619746d7065dddf4db"
  - "a0fbf27895edbabad4e0ff5ab4f388be839c28e0"
  - "5f5b4fb23bb062918550e687ba3c6f325e19032b"
---
## What went wrong
Several things can be open on top of each other: a dialog, a list in it, a hint, a review. One Escape should close the top one. Instead something that was just opening, just closing or lying underneath took the key or the click.

So a review stayed open after Escape, a dialog closed when only its list should have, and a welcome card went away in place of the selection. It mostly touches people who work with the keyboard around the Ontology map and in dialogs.

## Why nothing stopped it
Many parts of the screen listen for Escape on their own. The map has a tested order for what closes first, but the welcome card, hints and lists stand outside it. The tests press a key when everything has stopped moving, and these faults live in the fraction of a second while something opens or closes.

One test did catch the hint that took the key. It ran only after the merge, and by its repair's own words it had failed on the main branch since that button got its hint. Two repairs, for the hint and for the welcome card, added no new test. The written test rules now ask for a key press during the movement, but nothing enforces that.

## Each time
- 053a43e416c29691a3d92f8bfa05fde4122a7261 For a moment after closing, a window still took clicks and keys.
- b04d2abb95fcef48da952e454f50ea2da24ed119 With a concept selected, Escape closed the welcome card instead of letting go of the selection.
- b0a1892481b5fb3385e49dc669010fa955a774cb Escape pressed while a review was still opening went to the map, and the review stayed open.
- 1aa822fbfa062a4ebfb3043fbc5aa704409ce052 Escape in an open list closed the whole dialog around it.
- a015a0d668e65533c00bf8409e5cec0115d5d2a7 The dark background of a dialog that was closing still caught the next click.
- 2a962cad2fad2470dc1b1943625f3dda1ce5c0e5 A hint that was fading out took the next Escape, so the review panel stayed open.
- 33a9ae46f48fd21f91fcef1d832a6a8463e395a6 Closing the agent panel opened a hint on its button, and that hint took the next Escape.
- 5f7ae564fb8e146fbbc2cd77ab710778ad48676c Closing the map's view menu did the same, so the next Escape did not let go of the selection.
- 1738aaaeb70a08769820883537aee8fd0b402499 A click in a dialog opened from Settings closed both the dialog and Settings.
- d49d0093feec740948ef12619746d7065dddf4db Escape pressed just as a cited passage appeared closed the whole page instead of the passage.
- a0fbf27895edbabad4e0ff5ab4f388be839c28e0 Escape in the document drawer also let go of the concept chosen on the map behind it.
- 5f5b4fb23bb062918550e687ba3c6f325e19032b The same fault with that menu was repaired for all hints at once, in a separate change.
