# src/shared/lib/treemap

Pure treemap geometry, no DOM. `partitionInOrder(ordered, box)` returns one rect per item whose
area is its share of the box; `insetForGap(rect, bounds, gapPx)` turns edge-to-edge rects into rects a
whole-pixel gap apart with the outer edges flush; `fitTreemap(items, box, { floor, gapPx, fold })`
keeps the largest items that can all be drawn at least `floor` in size and folds the rest into one
item the caller values.

- Binary partition: items sorted by value (largest first, ties by `key`), the list cut where its
  running sum lands nearest half (d3's `treemapBinary` rule), the longer side cut in that
  proportion, both halves recursed. O(n log n). A run of zero values is halved by count.
- It bounds no aspect ratio: `[50, 1]` gives the 1 a 34:1 sliver. A map people read goes through
  `fitTreemap`, which binary-searches how many items to keep (O(n log² n) when the search is
  monotone, O(n² log n) at worst through its step-down) so every drawn rect meets the floor.
- Deterministic: the same items give the same rects, whatever order they arrive in.
- Consumer: the Overview's composition map (`src/views/project-detail/model/composition-layout.ts`)
  lays each row of domain columns with `fitTreemap` on a one-pixel-tall strip (every cut falls on
  the width), so a column narrower than the floor folds into "+N domains". Removing that screen
  leaves this module unused, not broken.
