# Atlas icons

Atlas's own icon set, drawn from scratch for the app's destinations. No glyph is
traced, copied or adapted from another icon set.

## The hand

- A 20-unit grid with a 2-unit margin: every line's ink and every point stay
  inside the live area 2–18.
- One pen: a line of `--icon-stroke` (1.5px) with round caps and joins. The
  width is set once on the root `<svg>` and scales with the viewBox, so it
  reads 1.5px at 20px and stays in proportion at 16px.
- Corner radii 2 or 2.5 on large shapes, 1.25 on small ones.
- A filled dot means a point (a node, today, the next run, a reading). Nothing
  else is filled.
- Glyphs are built from the four concept-kind primitives the map draws (hexagon
  project, rounded-rectangle domain, circle capability, square element) plus a
  line. The settings gear is the one exception. State changes the ink (`currentColor`), never the drawing or the hue.

## Files

| File | Job |
|---|---|
| `glyph-geometry.ts` | The primitives as path data: `hexagon`, `circle`, `roundedRect`, `spoke` |
| `atlas-glyphs.ts` | Every glyph as data: stroked paths, filled points and a one-line metaphor |
| `atlas-icon.tsx` | `AtlasIcon`: renders one glyph by `name` at `size`, with an optional `title` |

Which destination shows which glyph lives with the destinations, in
`src/shared/config/destinations.ts`. The grid, pen and fill rules are
checked by `tests/contract/brand/atlas-icon-grid.contract.test.ts`.

## Using it elsewhere

The three files import nothing but React. Copy them, define `--icon-stroke`
(the component falls back to 1.5px without it), and set the ink with `color`.

```tsx
<AtlasIcon name="automations" size={16} />
<AtlasIcon name="settings" title="Settings" />
```

## Adding a glyph

Draw it on the grid from the primitives, give it a metaphor, add it to
`ATLAS_GLYPHS`, and look at it at 20px and 16px on the dark surface before
using it. The contract test fails a glyph whose ink leaves the live area.
