# Measure a finished UI change

Run when the `/ui-proof` row names `pnpm ui:audit`: one affected state for a
local change, the full surface for a structural one. Small spacing, alignment
and overlap defects are judged poorly by sight, so measure first and attach the
picture as evidence.

```bash
pnpm build && node scripts/web/serve-built-folder.mjs --port=<your port> &
pnpm ui:audit -- --url=http://localhost:<your port> --route=<route?guides=off> --wait=<ready selector> [--widths=<affected widths>]
```

- Fix the state: one viewport and dataset, an explicit ready element rather than
  `networkidle`, reduced motion, the pointer off controls. `guides=off` keeps
  first-run overlays away; in Playwright call `seedFirstRunSeen(page)`.
- Exit 1 means overflow, occlusion, contrast or a scroll end to fix. When a
  check is missing, extend the script instead of writing a probe by hand.
- Children that differ in height by design name the reason in
  `data-ui-audit-unequal="<reason>"`.

What the script cannot see:

- A 16px value may be an undefined Tailwind step falling back to the root size:
  inspect the class, not only the value.
- Adjacent marks that differ only by hue need a separator that is not colour.
- Canvas nodes are not DOM: read `window.__atlasMap.nodes()` under `?e2e=1`, and
  the Node Spec for shape, radius and count.
- A drawing made from data varies by a stable id, never `Math.random`; every
  mark says what it is in text; every legend row names a mark on screen; and a
  printed number is checked once against its source by a route that shares no
  code with the screen.

Report the verdict in one line, the script's summary as printed, and each
defect with its fix and remeasured value.
