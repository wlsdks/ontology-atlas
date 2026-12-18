# Gesture test kit

Plays a hand's gesture on a map, reads where the map stands on every drawn
frame, and checks rules that must hold on each of them. A spec that reads only
the end of a drag cannot see a jump, a swing or a map that starts by itself;
this kit can. It serves Flat, Hex and Neural, and drag, pan, zoom, tilt and
coasting.

## What each part proves

| File | Job |
|---|---|
| `gesture-trace.ts` | A gesture as data: timestamped events for our own hands (`TRACKPAD_120`, `MOUSE_60`, `FLICK`, `PRESS_HOLD_RELEASE`) and wheel ticks |
| `gesture-input.ts` | Sends one event through CDP `Input.dispatchMouseEvent`, the browser's own input path |
| `gesture-stage.ts` | Stops the page's clock and draws one frame at a time, so a run repeats exactly |
| `live-stage.ts` | The same recording on a running clock, for a spec that measures the drawing work, which a stopped clock reads as zero |
| `map-pose.ts` | Where the map stands, in one shape for the Flat and Neural probe and for the Hex probe |
| `frame-recorder.ts` | The pose of each frame beside the input the page itself received |
| `hand-gains.ts` | What a pixel of the hand does to each axis, from the product's own constants |
| `frame-invariants.ts` | The rules for every frame; each returns the broken frames by number |
| `node-drag-invariants.ts` | The rules for every frame while the hand holds a concept |
| `gesture-checks.ts` | All the rules of one pan, Hex tilt, Neural turn or wheel zoom, in one call |
| `run-relations.ts` | The rules between gestures: undoing, splitting, more or fewer steps |
| `random-paths.ts` | Random drags (fast-check), a logged seed, and the smallest path that breaks |
| `frame-timing.ts` | Real-time frame gaps, on a running clock |
| `press-points.ts` | Bare map to press on, and Neural's grip edge, read from its cursor |
| `gesture-kit.spec.ts` | The kit against itself: each rule passes a faultless pan and names a planted fault |

## Writing a gesture spec

```ts
await page.clock.install();            // before the first goto
await openMapOnApp(page, address);
await waitForMapSettled(page);         // arrive at a still map on the running clock
const stage = await takeMapStage(page, readAtlasMapPose); // readHexBoardPose for Hex

const pan = await stage.play(dragTrace(await findGround(stage, CANVAS), [{ x: 120, y: 60 }], FLICK));
expect([
  ...everyValueFinite(pan),
  ...followsHand(pan, panGains()),
  ...stillWithoutInput(pan),
  ...holdsStill(pan, ["scale"]),
  ...noJumpAtRelease(pan, panGains()),
  ...coastOnlySlows(pan, panGains()),
  ...settlesWithin(pan, 100),
]).toEqual([]);
```

- `stage.play` records a trace, `stage.record` whatever else moves the map (a
  key, a pinch). Both go on until the map rests.
- `stage.play` takes a second argument, called after each drawn frame: read there
  what the pose does not hold, such as the names drawn.
- To do something while the button is down, play `holdTrace`, then `carryTrace`
  for each further leg and `letGoTrace` at the end. `stage.drawUntil` draws
  frames until an answer from outside the page's clock, such as a saved file,
  arrives. `joinRecordings` makes one recording of the parts.
- A concept let go glides on after the camera rests: call `restConcepts` before
  the next press on one.
- The stage owns the clock. The waits in `settle.ts` count real frames, in
  which a stopped map never moves, so they return at once and prove nothing.
  `page.clock.resume()` gives the clock back.
- Under reduced motion nothing coasts. Emulate `no-preference` to test a throw.
- The ground moves with the map: look for a press point before every press.
- Aim inside the edge a map springs back from; that spring is a move back, and
  `coastOnlySlows` says so.
- Give `followsHand` the frames a map may spread one report over (Neural: 4)
  and a tolerance only where a map publishes rounded figures.
- A tilted Hex board draws its ground shorter up and down. `hexPanProblems`
  compares the drawn ground with the hand, and `fromHexCorner` finds the ground
  under a point. Read a board of thousands with `readHexCameraPose`.
- For a Shift-drag wrap the trace in `withShift`; a key held through
  `page.keyboard` does not reach the kit's events.
- A press shorter than 7 px is a click. Random paths always go farther.
- `steadiestPlay` needs the running clock: use it on a page without
  `page.clock.install()`. It plays the gesture three times and returns the best
  play, so a pause of the machine fails nothing and slow drawing still does.
  Assert only `LONG_FRAME_MS`; the other figures are printed.

A failure names frames: `frame 12 (192 ms): x stepped 22 where the hand asked
for 8`. `GESTURE_SEED=<number>` replays a random run, `GESTURE_SEED=random` and
`GESTURE_RUNS=<n>` search further. The seed in a spec is fixed, so one commit
always gets one answer.

## How the browser treats replayed input

Measured 2026-12-18 in Playwright 1.62's headless Chromium; the first test of
`gesture-kit.spec.ts` holds these.

- **Moves waiting together are merged.** Eight moves sent at once arrived as
  four or five `pointermove` events; `getCoalescedEvents()` still lists all
  eight, and only on a secure origin. A move whose command is awaited arrives
  alone. The stage awaits each, so every point of a trace reaches the map.
- **The CDP timestamp reaches `event.timeStamp`.** It is sent in epoch seconds
  and read relative to `performance.timeOrigin`; a time before the origin reads
  as 0. Under `page.clock`, `event.timeStamp` is the page clock's time instead,
  which the stage sets to the trace's.
- **A wheel command is answered before the page handles it**, so the stage
  waits for the event itself.
- **A wheel's pixels arrive divided by `deviceScaleFactor`**, from CDP and from
  `page.mouse.wheel` alike. `gesture-input.ts` multiplies them back, so a trace
  holds the pixels the page reads.
- **A wheel event carries whole pixels**, so zoom about a whole-pixel point: a
  fraction lost there reads as ground slipping from under the cursor.

## Licences

The kit uses Playwright (Apache-2.0), CDP and fast-check (MIT). Its traces are
our own curves. Never copy code or recorded input from another map, canvas or
drawing project into it.
