# Map performance

Run for the `/ui-proof` row "map drag, pan, zoom, hit test, frame loop"; run the
motion row too when the motion itself changed.

A node drag and a background pan look the same from outside: both show a
`grabbing` cursor. A failed grab silently becomes a pan, and a pan costs about
2 ms a frame where a drag of 3,000 nodes cost about 140. A real report was
dismissed six times because the measurement was panning.

```bash
pnpm build && npx serve out -l 4173
node scripts/perf/perf-node-drag.mjs
```

1. Discard a run unless the script reports a node grab.
   `window.__atlasMap.interaction()` under `?e2e=1` says `node`, `pan` or `idle`
   during the gesture; `nodes()`, `camera()` and `backing()` give the rest.
2. Use real input (`page.mouse.*`). A synthetic PointerEvent cannot capture the
   pointer and becomes a pan.
3. Run headed. Headless has no display backpressure: it measured 44 fps where
   the device measured 7. Only the cost of our own work transfers.
4. Report `work`, not the frame `gap`, which holds the refresh rate and about
   24 ms of protocol. A gain below 8 ms may show only in `work`.
5. Measure a small map (`synth=31`) beside the large one (`synth=3000`).
6. Add `guides=off`, since an overlay takes the input, and never reuse a Chrome
   profile folder.

For the relaxation alone, time `tick` of `createForceSimulation`
(`src/widgets/ontology-map/interaction/drag-relaxation/force-simulation.ts`) in
a test file you do not commit.

Chrome is measured here and the installed app draws in WKWebView: when the
change ships in the app, measure once more there
(`.claude/rules/surfaces.md`). Settings › Map background › Frame meter shows the
worst frame, which matters more than the average.
