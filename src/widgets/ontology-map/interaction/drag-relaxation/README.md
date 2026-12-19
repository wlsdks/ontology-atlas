# Drag relaxation

While a hand holds a concept on the map, the concepts tied to it shift a little
to make room. This module computes that shift: a few ForceAtlas2 iterations a
frame, on the main thread, seeded with the map's own arrangement. It is pure
and knows nothing of the canvas, React or the rest of the map.

| File | Job |
|---|---|
| `force-simulation.ts` | What the map calls: pin, move, tick, read the places, start again from new ones |
| `body-graph.ts` | Ids as numbers and edges as neighbour lists, built once per map |
| `bounded-scope.ts` | At most 512 concepts relax: the nearest to the hand by edges, ties by id |
| `force-atlas2.ts` | One iteration over typed arrays |

```ts
const sim = createForceSimulation(seeds, edges);
sim.pin(heldId, x, y);
// every frame
sim.movePin(x, y);
sim.tick(1, neighbourhood);
for (const [id, place] of sim.positions(neighbourhood)) draw(id, place);
// the hand lets go
sim.clearPin();
```

- **Bounds.** A tick costs at most 512² / 2 pairs. After the first frame a tick
  and a read allocate nothing while the same ids are asked for, and
  `positions()` hands out one Map it writes over: copy what must last.
- **Only a share of the motion.** The map's neighbour tug and its overlap pass
  run after this, in `ui/frame-loop/topology-world-motion-frame-stage.ts`, and
  are not bounded by this module.
- **The same input gives the same places**: no clock and no random number.

The arithmetic follows Jacomy, Venturini, Heymann and Bastian, "ForceAtlas2, a
Continuous Graph Layout Algorithm for Handy Network Visualization Designed for
the Gephi Software", PLoS ONE 9(6), 2014, and the settings the map has always
used. The map's arrangement itself comes from Rust
(`src-tauri/crates/map-layout`); this stays in TypeScript because a drag is
answered within its frame.
