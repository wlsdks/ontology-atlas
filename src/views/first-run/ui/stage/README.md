# Door stage

The door's right pane. One picture fills it at every window size:

- **A true first run:** one of five example maps builds itself (`exampleScene`,
  `door-examples.ts`), each its own shape grown in its shape's order: a pipeline
  whose stages slide out of the one before, islands that drift in before the
  organization lands, a deep tree grown depth first, a hub whose satellites
  bloom in angle order, and two centres that grow at once before the relations
  between them draw. A light walks only an order the data defines: the
  pipeline's from its source through its stages, the teams' as it carries the
  work on and each hand-off draws under it. The tree, the hub and the two
  centres have no order, so they rest once grown. Each launch picks one other than the
  last (`example-choice.ts`; the last id is a display preference in
  `localStorage`, `atlas.door.example`).
- **A recent folder:** its last map as domain islands, from the small picture
  its record keeps (`summaryScene` over `islandScene`,
  `src/shared/lib/vault-folder/map-summary.ts`). Each domain owns a disc sized by
  how many concepts it holds; its members fill it in a sunflower spiral and the
  concepts the picture did not keep are stippled. With no picture yet, one dot
  per concept from its last count (`placeholderScene`); with no concepts, the
  hub and three dashed places (`vacantScene`); a folder Atlas could not reach,
  a dashed hub in a dashed disc and one line saying so (`unreachedScene`).
  The hub is joined to its islands by lines, and the light walks them, only
  when every island touches the hub's disc; a looser map draws its hub alone,
  with no halo. The folder's kind badge (Code or FDE) is the vault's own count
  (`VaultContents`: any folder with documents that is not an organization
  folder is Code), so a folder counted for the first time gains it then.
- **An organization folder:** its hub with a line to one plain dot and name for
  each taught job, 12 rows at most, and its documents as one counted disc at the
  left (`organizationFolderScene`). A job is not a concept, so it wears no kind's
  mark, and no light walks: the lines have no order. Where the box is narrow the
  disc gives way first, then the lines, and a name is cut last. `DoorStage.tsx`
  says the names in the stage's label, since the drawing is hidden from a screen
  reader. Names that arrive while it is shown are a picture of their own, so they
  replace the count by a swap.
- **A starter's Preview, its creation step or the Code question:** what that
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
off while arriving gives way to the newest, so at most three are drawn: two
leaving and one arriving. The same
`key` with a new `compose` redraws in place, with no replay. A map of islands
leaves by drawing its members into their domains and its islands into the hub;
a picture cut off within its first `--motion-fast` crossfades out instead. At
most two pictures leave at once. Each layer mounts under its own generation
number, so a picture asked again while its earlier copy recedes plays from the
start; the receding copy holds still. A spec marked `cut` (a starter's creation
step, whose pane replaces the door's in one frame) swaps with nothing receding,
both ways, so no earlier picture stays under its caption. `DoorStage.tsx`
picks the scene, caption and legend.

Names are set as `labelBox` says, under the mark unless the picture puts one
over it or to either side (`labelSide`) where its relations leave that way; a
hub's name beside it stands further off, clear of the relations leaving its
corners. In the examples every relation keeps 6 px off every name but the
branches leaving the named mark itself. In every built picture a name fades in
only once every mark whose way in crosses it has landed (`labelAt`), so nothing
moves under a name that is showing. A name a relation runs under is set on the stage's
surface so the line stops at it; any other has no plate, so none shows as a
box against the hub's halo (`namesOverRelations`). The renderer shares `LABEL_GAP_PX`,
`LABEL_PAD_PX` and `LABEL_TYPE`; the starters' scripted places are tested to keep
every name clear down to the 1040 x 720 window's stage. An island's name is
tried away from the hub, then at sixteen angles round its disc, nearest first,
never over another disc, the hub, another name or the edge; where no whole name
fits it is shortened with an ellipsis, the full name its tooltip, so every
island keeps a name (`island-layout.ts`).

## Parts

| File | Job |
|---|---|
| `door-scene.ts` | Pure pictures: every mark's place, arrival step and source, every relation and lead, the light's tour, the names' boxes. Tested in `door-scene.test.ts` |
| `door-examples.ts` | The first-run examples: one entry each (id, domain message keys, camera stretch, a drawing in its own units with arrival steps and the light's tour); `exampleScene` frames one. Adding an example is one entry and its names under `firstRun.examples.<id>` in every locale. Tested in `door-examples.test.ts` |
| `example-camera.ts` | Fits a drawing to the pane: each axis fills its room, neither stretching past the example's bound over the other, and the spare room becomes even margins; names keep their pixel size. O(n · 40) by bisection |
| `example-choice.ts` | One example per launch, never the one shown last |
| `island-layout.ts` | A folder's map as islands, pure: disc packing, member spirals, specks, spokes, bridges and names. O(n + e + P·k⁴), P packing passes (at most 6). Tested in `island-layout.test.ts` |
| `DoorScene.tsx` | Draws a picture as SVG, the light, and the names above both on the stage's surface; `swappedLayers` decides which pictures are drawn |
| `StageKindMark.tsx` | The 14px kind mark the legend uses |
| `app/styles/motion-door-stage.css` | All motion: arrival steps, the exit, the light's walk (reading and path), pause and still rules |
| `app/styles/door-stage-tokens.css` | Surfaces, inks, edge and light alphas, the pane width |

## Timing

A folder's islands travel out of the hub over 0.45 of `--motion-slow`, their
members bloom out of their domain in spiral order across one `--motion-slow`
(above 80 members in all, one group per spiral band, at most four per island),
and bridges, spokes, specks and names fade in last; the hub never moves. Under
reduced motion a new map crossfades over the old in one `--motion-fast`. The
light walks the relations once, then the picture rests and paints nothing.

In the starters' and examples' pictures each mark arrives `--at` steps of `--motion-fast` after the picture starts,
rising out of its parent on `--motion-ease-place` or lifted out of a file in
the panel. Relations draw from the parent end; names follow, each once every
mark crossing it has landed (`withNameSteps`). A starter has no order for a
light to walk, so it rests once grown, with no halo. A folder's islands keep
the reading mark's light: once whole (`--scene-end`) it walks at most four
relations once (`--stage-walks`) over `--stage-period`, three
`--motion-expressive` steps with each hop a sixth of it, and the picture holds
still; nothing drifts. An example's light is the plain path walk instead
(`pathAt`, `PathWalk`): it sets
out as the picture reads whole (every arrival half done), one relation per
`--motion-slow` on `--motion-ease`, its trace fading over
`--motion-expressive`, with no ring at a stop and no swell of the hub. Every
example rests within 3.5 s of appearing (`door-examples.test.ts`). The walk pauses
off screen and in a hidden tab (`useReadingMotion`). A new picture mounts two animation frames after
the spec that asked for it (`useNextFrame`), so the click opening a starter's
step and the picture's mount never share a frame. Under reduced motion the finished picture fades in once
and nothing travels or loops.
