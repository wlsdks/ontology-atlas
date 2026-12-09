# src/shared/lib/treemap

Pure treemap geometry, no DOM. `binaryTreemap(items, box)` returns one rect per item whose area is
its share of the box; `insetForGap(rect, bounds, gapPx)` turns edge-to-edge rects into rects a
whole-pixel gap apart with the outer edges flush.

- Binary partition: items sorted by value (largest first, ties by `key`), the list cut where its
  running sum lands nearest half (d3's `treemapBinary` rule), the longer side cut in that proportion, both halves recursed.
  O(n log n). It keeps small cells readable where a squarified layout leaves trailing slivers.
- Deterministic: the same items give the same rects, whatever order they arrive in.
- Consumer: the Overview's composition map (`src/views/project-detail/model/composition-layout.ts`)
  lays domains, then each domain's capabilities, with it. Removing that screen leaves this module
  unused, not broken.
