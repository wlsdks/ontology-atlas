---
uid: 01024539-120b-461c-a68b-eef16ba8d327
slug: elements/map-frame-loop
kind: element
title: Map frame loop
display_en: Map frame loop
display_ko: 지도 프레임 루프
domain: domains/human-workbench
path: src/widgets/ontology-map/ui/loop/use-topology-loop.ts
created_by: "agent:claude-code"
dependencies: [elements/map-camera, elements/map-density-gate, elements/map-force-layout, elements/map-pointer-state]
relation_notes: { elements/map-density-gate: "You asked where the import moved after the loop hook was split: `useTopologyVisibilityState` in src/widgets/ontology-map/ui/loop/use-topology-visibility-state.ts takes `ClusterChip` from model/layout/density-gate.ts and holds this frame's chips (`clusterChipsRef`) and not-drawn set (`clusteredIdsRef`) for hit-testing.", elements/map-pointer-state: "You asked where the import moved after the loop hook was split: src/widgets/ontology-map/ui/input/use-topology-interaction-state.ts imports `INITIAL_POINTER_MACHINE_STATE` from src/shared/lib/map-canvas/pointer/pointer-state-machine.ts, and `useTopologyInteractionState` seeds the loop's pointer ref with it.", elements/map-camera: "src/widgets/ontology-map/ui/frame-loop/topology-physics-step.ts imports `stepCamera` from the camera module and advances it once per frame in `stepTopologyPhysics`; the loop runs that step inside the camera stage that `createCameraFrameStage` (src/widgets/ontology-map/ui/frame-loop/topology-camera-frame-stage.ts) builds, and `useTopologyFrameLoop` in src/widgets/ontology-map/ui/frame-loop/use-topology-frame-loop.ts creates that stage.", elements/map-force-layout: "src/widgets/ontology-map/ui/frame-loop/topology-dial-release.ts imports `createForceSimulation` from the force layout module (src/widgets/ontology-map/interaction/drag-relaxation/force-simulation.ts); src/widgets/ontology-map/ui/frame-loop/topology-world-motion-frame-stage.ts calls it through `simulationAt` and `dialReleaseHoming` while the world moves, and `useTopologyFrameLoop` in src/widgets/ontology-map/ui/frame-loop/use-topology-frame-loop.ts creates that stage." }
---

Drives the map one frame at a time: reads the current state, advances the physics and the camera, and hands the renderers what to draw.

## Includes
- The per-frame step that ties layout, camera, interaction and drawing together.
- The idle and ambient-sleep gates that stop the loop doing work when nothing is moving.

## Excludes
- Deciding where nodes belong, which the layout role owns.
- Deciding what a pointer gesture means, which the pointer role owns.

## Uncertainty
- On 2026-11-19 its head and hand-off were read: `useTopologyLoop` gathers state from `useTopologyVisibilityState`, `useTopologyInteractionState` and the realm and presentation state hooks, then passes it to `useTopologyFrameLoop` (`src/widgets/ontology-map/ui/frame-loop/use-topology-frame-loop.ts`), which builds the dome, world-motion, camera, cluster, realm, reveal and presentation stages and runs them once per frame through `createFrameLoop` (`src/shared/lib/scheduling/frame-loop.ts`), which asks the browser with `requestAnimationFrame` (corrected 2026-12-28). The middle of the loop was skimmed, and no frame was rendered for this note.
- Re-read 2026-12-12 where `use-topology-loop.ts` began forwarding a selection's impact to the Flat frame, which lights it hop by hop; the per-frame role above is unchanged.
- The four dependency notes were checked again on 2026-12-24 by their imports.
