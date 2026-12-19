---
repeated_fixes_schema: repeated-fixes/v1
title: "The map moves to the wrong place after selecting, letting go or opening a panel"
fixes:
  - "c64c57cb511f0a985175d6ab2acc235591e6106b"
  - "9085ff41254e69bab159e1e98e1199c2aea2c9ec"
  - "1196fae380e4c52f188f4d8b0fa98f99c6e05dce"
  - "a12ae2e62ef7f4fa26be17f3ca001d65d6efd7d7"
  - "36cf4ec0c127bb7bab105d988b2c0d8b8cb92737"
  - "2bbcb90b61f33d69c40be358d21d8d47fdbb0f4c"
  - "1552406e93e64f8c740be37eea8c24b7f19db81f"
  - "f49b26b7c6ed50de5b0f7c065e0c46704cf96741"
  - "bd4db37052d8a9e7c0dcc0459fe195be41ecaec5"
  - "b8c561a6333a4ce28cd53b00598c911e700b70b3"
  - "38ff0d8b9c1af519fd17f0fe96a192927616e9c8"
  - "a877dce6d295de33250544574b3ab8ac82c83e7f"
  - "7f27b2857b5ba2958b76b91598b034045dba2016"
  - "2fb82748a861449e7a1a228dd7c8c687206951ae"
  - "4bfc1ea8f67ba0beaae7b437d159f8921b6131b1"
  - "e3fdc4d3643806f59c3be4f8c2c763b82e0dc295"
  - "e52bba7b8a45b385214e45b7333848a774fef817"
  - "309d7fa4276586766f5cc830a086b26618eb4cc7"
  - "dc651def2fd57f6d58dbeeb4951505220796c17b"
  - "7dd9cd3350b671645f0b33dd1f92b56207265ed2"
  - "ec4450c1e361623170e989fec5022c95eecdb98a"
  - "2f27118f4803fcb5c8e7fdc996168d6301a8900b"
  - "cbc234d212070843446fa835c8bcc37fbbfc4160"
---
## What went wrong
The Map camera decides which part of the map is in view. After a selection, after Escape, or when a panel opened, it often came to rest in the wrong place: too small, off centre, or with the chosen concept under a panel. Pressing "fit" then moved the map again.

Nothing is lost, but people lose their place, and it happens in the most common action on the map.

## Why nothing stopped it
Selecting, letting go, opening a panel and pressing "fit" each work out their own resting view. Some counted the open panels and some did not. A repair in one of them did not reach the others.

The tests checked one step at a time, such as choosing a concept from search. They seldom checked two in a row, such as selecting, closing the side panel and then pressing Escape. Newer tests cover such rows of steps for the flat view. Of all the camera tests, only one is always run before a merge; the others run when the list of checks names them, or after the merge. Other views have fewer of these tests.

## Each time
- c64c57cb511f0a985175d6ab2acc235591e6106b Showing everything centred the map behind the open list, so the next "fit" moved it.
- 9085ff41254e69bab159e1e98e1199c2aea2c9ec With everything shown, pressing "fit" jumped to a second, smaller picture.
- 1196fae380e4c52f188f4d8b0fa98f99c6e05dce Asking for a path between two domains pushed other domains off the screen.
- a12ae2e62ef7f4fa26be17f3ca001d65d6efd7d7 Closing the detail panel returned to another view than the one "fit" gives.
- 36cf4ec0c127bb7bab105d988b2c0d8b8cb92737 Escape after opening a link centred the map next to a panel that was already leaving.
- 2bbcb90b61f33d69c40be358d21d8d47fdbb0f4c A concept chosen from the list or from search could land with its name under the panel.
- 1552406e93e64f8c740be37eea8c24b7f19db81f One click and one Escape left the map zoomed in and cut off.
- f49b26b7c6ed50de5b0f7c065e0c46704cf96741 In the neural view, a click moved the whole picture even after the person had turned or zoomed it.
- bd4db37052d8a9e7c0dcc0459fe195be41ecaec5 In the neural view, the camera stopped short of its goal and the map never came to rest.
- b8c561a6333a4ce28cd53b00598c911e700b70b3 Opening or closing the agent panel moved the view away from the selected concept.
- 38ff0d8b9c1af519fd17f0fe96a192927616e9c8 Escape returned to a view made for another panel width, leaving the map small or under the panel.
- a877dce6d295de33250544574b3ab8ac82c83e7f Escape pressed while the agent panel was closing cut the movement off half way.
- 7f27b2857b5ba2958b76b91598b034045dba2016 Opening a remembered folder kept the view that was made for the sample map.
- 2fb82748a861449e7a1a228dd7c8c687206951ae Zooming out past the full view made a domain's name cover its members.
- 4bfc1ea8f67ba0beaae7b437d159f8921b6131b1 After that repair, closing the agent panel left the camera below its new limit, so it did not rest where it should.
- e3fdc4d3643806f59c3be4f8c2c763b82e0dc295 A map that an agent had made larger kept the view of the smaller one.
- e52bba7b8a45b385214e45b7333848a774fef817 Zooming right after an arrow key lost the concept that had just been reached.
- 309d7fa4276586766f5cc830a086b26618eb4cc7 The zoom keys pushed the selected concept toward the edge and out of the picture.
- dc651def2fd57f6d58dbeeb4951505220796c17b Fitting the map from the View menu left room for that menu while it was already closing.
- 7dd9cd3350b671645f0b33dd1f92b56207265ed2 In the neural view, turning the map changed the zoom and then pulled it back.
- ec4450c1e361623170e989fec5022c95eecdb98a In the neural view, the map slid by itself after each turn while a concept was selected.
- 2f27118f4803fcb5c8e7fdc996168d6301a8900b In the neural view, a small change of the window's size made a turned map jump.
- cbc234d212070843446fa835c8bcc37fbbfc4160 In the neural view, making the window narrower could put the selected concept under its own panel.

## Since then
- 2026-12-19: The daily full browser run now leaves out the tests that measure the map's picture and its movement. Such a test runs when the list of checks names it for the changed file, or when someone asks for it. The words "or after the merge" above no longer hold for them.
