# Ontology reading mark

The wait mark for "the ontology is being read". Five concepts in the map's kind
silhouettes (project hexagon, domain rounded rectangle, capability circle,
element square with its hole) settle into a small constellation, the relations
draw out from the hub, and one light then tours them on a calm loop. It is
decoration: the host's words carry the status.

## Use

One call: `<OntologyReadingMark />`. `WaitStage` draws it for `mark="reading"`.

## Parts

| File | Job |
|---|---|
| `reading-constellation.ts` | Pure picture: concepts, relations, the light's tour, outline-to-outline segments |
| `ontology-reading-mark.tsx` | Draws the picture as SVG with tokens only |
| `use-reading-motion.ts` | Writes `data-reading-motion`: `running`, `paused` (off screen or hidden tab) or `still` |
| `app/styles/motion-reading.css` | All motion: keyframes, delays, pause and still rules |

## Timing

Everything is a step of the `--motion-*` ramp.

- Entrance, inside `--motion-choreography`: the hub lands first, each other
  concept one `--motion-fast` later, rising from part of the way toward the hub
  on `--motion-ease-place`; each relation draws from its source end by `scaleX`
  over `--motion-slow`. Inside a delayed `WaitStage` it starts with the stage
  (`--route-loading-delay`).
- Loop, six `--motion-expressive` steps (3.6 s): four hops of one light, one
  step each, eased in and out, the relation lighting behind it and a ring
  leaving each concept it reaches; when it comes home the hub's halo blooms,
  then rests. Every part is transparent or back at its first value at the end
  of the loop, so the loop has no visible seam. A hop's keyframes span one
  sixth of the loop; change the step count and the percentages together.
- Far points twinkle by opacity on the same loop, phase-shifted.

Only `transform` and `opacity` move. Reduced motion, or no visibility observer,
shows the composed still frame: everything drawn, one relation lit, the hub's
halo at rest.

## Moving it elsewhere

Copy this folder and `app/styles/motion-reading.css`, and provide the tokens it
reads: `--map-node-fill-*`, `--map-node-stroke-*`, `--map-node-hole-fill`,
`--color-indigo-accent*`, `--color-indigo-text-soft`, `--color-indigo-line-a40`,
`--color-text-primary`, `--color-text-quaternary` and the `--motion-*` ramp.
