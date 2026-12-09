# Door stage

The door's right pane. One picture fills it at every window size:

- **A true first run:** an example map builds itself (`exampleScene`).
- **A recent folder:** its last map, from the small picture its record keeps
  (`summaryScene`, `src/shared/lib/vault-folder/map-summary/`). With no picture
  yet, one dot per concept from its last count (`placeholderScene`).
- **A starter's Preview, its creation step or the Code explainer:** what that
  starter makes. Code lifts concepts out of files (`codeScene`), FDE fills the
  seven type folders with documents (`organizationScene`), Empty grows one of
  each kind (`emptyScene`). FDE's and Empty's panels list the creation step's
  rows (`folderPreviewRows`, `src/widgets/new-folder/`), built from the
  starter's scaffold, so the written rows are exactly what Create writes, drawn
  in brighter ink; a row still to come (a source, a folder the agent fills) is
  dashed and lights only while it hands over, and a note says what a row is
  for where the panel has room.

## Use

`<DoorScene spec={{ key, compose }} />`, where `compose(width, height)` returns
a `ScenePicture`. A changed `key` swaps pictures: the old one recedes while the
new one builds. A picture already receding finishes its own exit, and one cut
off while arriving gives way to the newest, so at most two are drawn. The same
`key` with a new `compose` redraws in place, with no replay. Each layer mounts
under its own generation number, so a picture asked again while its earlier
copy recedes plays from the start; the receding copy holds still. `DoorStage.tsx`
picks the scene, caption and legend.

Names are set as `labelBox` says, the renderer and the clearance pass sharing
`LABEL_GAP_PX`, `LABEL_PAD_PX` and `LABEL_TYPE`. A folder's map drops a name that
would cover another name or mark; the starters' scripted places are tested to
keep every name clear down to the 1040 x 720 window's stage.

## Parts

| File | Job |
|---|---|
| `door-scene.ts` | Pure pictures: every mark's place, arrival step and source, every relation and lead, the light's tour, the names' boxes. Tested in `door-scene.test.ts` |
| `light-tour.ts` | The path the light walks: in along one branch, through the hub, out along the deepest. Bounded, so a damaged tree still ends it |
| `DoorScene.tsx` | Draws a picture as SVG, the light, and the names above both on the stage's surface; `swappedLayers` decides which pictures are drawn |
| `StageKindMark.tsx` | The 14px kind mark the legend uses |
| `app/styles/motion-door-stage.css` | All motion: arrival steps, the exit, the breathing, the light's loop, pause and still rules |
| `app/styles/door-stage-tokens.css` | Surfaces, inks, edge and light alphas, the pane width |

## Timing

Each mark arrives `--at` steps of `--motion-fast` after the picture starts,
rising out of its parent on `--motion-ease-place` or lifted out of a file in
the panel. Relations draw from the parent end; names follow. Once whole
(`--scene-end`) the picture breathes while the reading mark's light walks at
most four relations. Both loops pause off screen and in a hidden tab
(`useReadingMotion`). Under reduced motion the finished picture fades in once
and nothing travels or loops.
