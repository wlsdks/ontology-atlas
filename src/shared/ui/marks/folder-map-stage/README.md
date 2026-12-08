# Folder map stage

The door's right half. It draws a recent folder's last map from the small
picture its record keeps (`summarizeVaultMap`,
`src/shared/lib/vault-folder/map-summary/`). The project hexagon sits at the
centre. Domains, capabilities and elements stand on rings around it, drawn in
the map's four kind silhouettes. One light then walks the relations in primary
ink. The picture is decoration: the caption and legend beside it carry the
facts.

## Use

- **A recent folder:** `<FolderMapStage mapKey={key} summary={record.mapSummary} />`.
  A changed `mapKey` swaps maps. A summary that is missing or unreadable draws a
  dimmed placeholder constellation with no light. A box with no size (the stage
  hidden below `lg`) composes nothing.
- **A true first run:** `<KindExampleStage files={...} kindLabels={...} />`
  draws four example files, each beside the shape its `kind:` becomes.
- **A true first run, FDE chosen:** `<SourceExampleStage lines={...} />` draws
  sentences of a note or a mail, each with who said it and when, beside the
  type of organization document that records it.
- **A legend mark:** `<StageKindMark kind={kind} />` is the 14px shape, drawn
  in `currentColor`.

## Parts

| File | Job |
|---|---|
| `stage-picture.ts` | Pure picture: pixel positions, outline-to-outline segments, the light's tour (bounded, so a damaged tree still ends it), the size cap, and first-ring names thinned so none overlaps. O(n + e) |
| `folder-map-stage.tsx` | Draws the picture as SVG, keeping at most one leaving and one arriving map |
| `stage-kind-mark.tsx` | The four kind silhouettes in stage tokens, and the legend mark |
| `kind-example-stage.tsx` | The first-run example: file cards, leads, shapes |
| `source-example-stage.tsx` | The first-run example of an organization folder: source sentences, leads, document types |
| `app/styles/motion-door-stage.css` | All motion: entrance delays, the exit, the light's loop, pause and still rules |
| `app/styles/door-stage-tokens.css` | Surfaces, inks, edge and light alphas, the pane width |

## Size

The radius grows with the square root of the drawn concept count, at 40px per
concept. It stays between 72px and the box's half side less 36px. A small
folder therefore sits small in the centre, and a large one fills the box
without crossing its edges.

## Timing

- **Entrance:** each ring starts one `--motion-fast` after the ring inside it.
  Concepts rise out of the hub on `--motion-ease-place` and fade in. Relations
  draw from their parent end over `--motion-slow`. Labels follow.
- **Switch:** the leaving map recedes on its own `motionDoorStageOut` keyframe
  (opacity and a slight scale, `--motion-base`, `--motion-ease-exit`). It is
  removed when that animation ends.
- **Loop:** the light uses the reading mark's keyframes and period: six
  `--motion-expressive` steps, starting after `--motion-choreography`. It makes
  at most four hops: in along one branch, through the hub, and out along the
  deepest branch. Every part returns to its first value, so the loop has no
  seam.

Only `transform` and `opacity` move. `useReadingMotion` pauses the loop off
screen or in a hidden tab. Under reduced motion it draws the finished still
frame instead: the whole map, one relation lit, the hub's halo at rest. There
is no leaving map in that frame.

## Moving it elsewhere

Copy this folder, `app/styles/motion-door-stage.css`,
`app/styles/door-stage-tokens.css`, and the reading mark it borrows
(`../ontology-reading/`, `app/styles/motion-reading.css`). Then provide the
tokens they read: `--color-text-primary`, `--color-text-tertiary` and the
`--motion-*` ramp.
