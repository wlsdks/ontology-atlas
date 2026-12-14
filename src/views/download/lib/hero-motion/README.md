# Overview hero play

The Overview's first-screen window plays what follows a commit over two real
captures of the app on this repository. This folder holds the pure parts; the
host renders the layers and calls them once.

| File | Job |
|---|---|
| `hero-motion-timeline.ts` | The facts type, the steps, every layer's keyframes (opacity and transform only), the first and last frames, and the geometry helpers that place a layer over the picture |
| `hero-motion-player.ts` | Plays the tracks once on one WAAPI clock: starts when first allowed, pauses when not, replays from a step |

## Inputs

`HeroMotionFacts` comes from `pnpm gateway:capture -- --only=hero-window`, which
shoots the resting map (`hero-map.<locale>.webp`), the same map with a concept
open (`hero-window.<locale>.webp`) and writes, in window pixels, the amber-ringed
concepts, the pressed concept, the camera step between the two (checked against
every ringed concept within 2px), the open panel and its changed line, the
window's surfaces that both pictures draw in one place (`chrome`) and those only
the resting map draws (`restChrome`). The ringed concepts are read from the
resting picture's own amber pixels and ordered cluster by cluster, the pressed
one last. The JSON lives in `src/views/download/model/hero-motion/`.

## Using it elsewhere

1. Render a stage at the capture's ratio with one element per layer, marked
   `data-hero-layer` (and `data-hero-index` for the per-concept patch, the
   per-surface `restChrome` and the per-step bar); `HeroMotion.tsx` is the
   reference host. `clipWithout` and `clipTo` cut the moving map and its
   surfaces apart so only the map moves.
2. Call `createHeroMotionPlayer(heroMotionTracks(facts), find, onState)` once
   the elements exist, then `setAllowed(inView && tabVisible && !paused)`.
3. Paint `heroMotionStart` from CSS for a page that will play, so nothing jumps
   when it starts, and leave `heroMotionStill` for reduced motion and a page
   without scripts.

Remove it by deleting this folder, `HeroMotion.tsx` and the hero-motion JSON,
and rendering the open capture alone.
