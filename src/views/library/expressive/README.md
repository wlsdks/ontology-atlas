# The Library's expressive layer

Self-contained pieces that give the Library a ground. The model modules are pure: plain data
in, plain numbers out, no three.js, no canvas, no React, no DOM, no clock. The host
(`ui/first-run/LibraryConstellation.tsx`) owns the frame, the device pixel ratio, the ink and
the sleep, and it is one call from each empty stage. Delete this folder and that host and the
Library is back to a flat panel on a black field; copy the folder, the host and the tokens and
the object works on any screen.

Same contract as `src/widgets/ontology-map/expressive/`, and the same reason: an effect
nobody can lift out is an effect nobody can remove.

| Module | What it owns | Host |
|---|---|---|
| `constellation-model.ts` | where a folder's marks go: pages on an inner shell, sources on an outer one, both on a Fibonacci spiral, each cited source pulled toward the page that cites it | `constellation-scene.ts` |
| `assembly.ts` | the order marks arrive in (documents, then write-ups, then citations) and when each settles | `constellation-scene.ts` |
| `constellation-scene.ts` | the three.js object — instanced cubes and spheres, citation lines, fog, the slow turn, the pointer parallax | `LibraryConstellation.tsx` |

## Where it is drawn, and why only there

| Screen | Drawn | Why |
|---|---|---|
| Library, no folder open | the constellation, the stage's subject | The shape of the thing a person is about to make, drawn whole above the ask, with its two marks named beneath it. The object is anonymous and deterministic — never a claim about files they have. |
| Library, folder open that holds nothing to go by | the same anonymous object, alone over the one act | The same promise, before the first file lands. |
| Library, folder with documents or open lines, no source yet | nothing, and three.js is not loaded | The folder's own text says more about what to do than an object that is about no folder. |
| Library, folder with sources | nothing | Tried three ways and cut. A working folder's object is small — the frame that settled it had six documents and four write-ups — and ten marks across half a pane read as debris drifting into the cards, not as a ground. |

The last row protects what `docs/DESIGN-SYSTEM.md` states as *a mark carries a fact or it
goes*: once the folder has files, the object's marks would be facts, so they may only be
drawn where they can be read as facts.

## Tokens

A glass panel over the object was built and cut in the same session — the copy stands
beside the object now, not on it — and its three tokens (`--color-panel-a80`,
`--color-panel-a92`, `--library-glass-blur`) went with it. So did `--library-spine-rim`,
whose only consumers were the shelf's coloured rims. An unused token is misinformation.

Ink comes from the existing ramps and is read at mount:
`--color-text-secondary` (sources), `--color-text-primary` (pages),
`--color-indigo-accent` (page emission), `--color-indigo-brand`
(citation lines). `--sheet-canvas` is the fog, so a far mark fades into the sheet it stands on.

## Contracts the object keeps

- **Reduced motion stops it dead.** The host registers no loop; it draws one still frame
  of a deterministic object: **0 rAF callbacks per second** under
  `prefers-reduced-motion: reduce`.
- **It is never blank.** Mounting ends in a drawn frame, also when the viewport observer reports
  late or not at all, or the canvas is resized at rest.
- **It sleeps.** It uses `ambientSleepFactor` from the map — full speed until 30s after
  the last input, a 2s deceleration to a complete stop, and any input restores it on the
  next frame. It releases its frame callbacks while asleep, hidden or outside the
  viewport. A returning constellation resumes assembly at its visible-time phase,
  including a model replaced while hidden; it uses a fresh wake clock and keeps the
  settled still if viewport observation is unavailable. Resizing it while asleep repaints
  the canvas instead of leaving its cleared backing buffer blank.
- **Nothing moves fast.** One turn takes four minutes. Nothing crosses the eye while a
  sentence is being read — which is the rule the Library's own 2D graph was corrected on
  when its ambient drift was cut (`docs/DECISIONS.md`, 2026-09-08).
- **It is `aria-hidden` and `pointer-events-none`,** and that is a statement rather
  than an omission: every fact it could draw is also in the copy beside it, so a reader
  who never sees a canvas loses nothing.
- **It is deterministic.** Same folder, same object. A screenshot gate can compare two
  frames, and a reduced-motion viewer gets a considered still rather than whatever
  `Math.random` produced that second.
- **It degrades to nothing.** No WebGL context, and the host leaves out the square and its names.

Decision: `docs/DECISIONS.md`, 2026-09-09 "The Library gets a ground".
