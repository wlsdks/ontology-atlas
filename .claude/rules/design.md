---
paths:
  - "src/**/*.tsx"
  - "src/**/*.css"
  - "src/**/ui/**"
  - "src/shared/motion/**"
  - "src/widgets/ontology-map/**"
  - "app/**/*.css"
  - "eslint.config.mjs"
  - "docs/DESIGN-SYSTEM.md"
---

# Design rules for building screens

Working decisions for UI source. Values live in code: `pnpm design:tokens`
prints them. `docs/DESIGN-SYSTEM.md` (about 60 KB) holds the rules; open the
section you need from its table of contents. Why each gate is shaped as it is:
`.claude/rules/design-gates.md`.

Before changing a screen or a flow, one `product-designer`, led one question at a
time, draws it from real data, and a fresh one tries to refuse the built result
(`/ui-build` §0-P).

Build rendered work in slices and look at each one: baseline, one coherent
slice, then a fresh accessibility tree and screenshot in the actual browser,
WebView or app, correct, and repeat (`docs/PRODUCT-DESIGN-OPERATING-SYSTEM.md`
scopes it per change class; `/ui-build` has the steps). DOM geometry
complements the capture. Motion needs the real recording in `/ui-proof`.

## Fixed scale contract

Workbench chrome (headers, toolbars, tab bars, side panels) is fixed; divergence
is a defect. Source: `docs/DESIGN-SYSTEM.md`, "Scale fixed contract" and
"Line-height ramp".

- Chrome pills and tiles are 36px (`--chrome-tile-size`); chrome labels use
  `text-body` (13px).
- The rail is 52px of icons, or 64px with names by a Settings choice
  (`data-rail-names`); a tile without its name shows it in `RailTileLabel`.
  Icons are one 20px step (`--app-nav-rail-icon-size`). It has no
  brand mark and no folder tile; its top cell clears the macOS window buttons.
- One title bar, `--app-title-bar-height` (44px): the window draws no native
  title, and the page's `PageHeaderBar` reads page name (at x 84 of the
  window on every page), folder chip (`features/vault-switch`), views,
  live fact, actions. A page never says its name again under it. Views that do not
  fit take a row under the bar, `--page-toolbar-height` (48px). A map without
  the bar leads its top chrome with the folder chip.
  Rules: `docs/DESIGN-SYSTEM.md`, "Title bar".
- Do not scale UI at 1920px and wider; only 2400px and wider may use 1.1×.
- Body type is self-hosted Pretendard Variable.
- Register every new type step in `TYPE_RAMP_STEPS`, leading step in
  `LEADING_RAMP_STEPS` and radius step in `RADIUS_RAMP_STEPS`
  (`src/shared/lib/cn.ts`); tailwind-merge silently drops unregistered steps.
- Size and line height are a pair. Use named ramp utilities: a `--leading-*`
  step for UI, `prose` for authored text, `display-tight` for names or numbers
  of at most two lines. Raw `text-[Npx]` and `text-[var(--text-body)]` lose the
  pair. `--leading-hero` is live through `text-hero`.
- Text that inherits the 16px root has escaped the ramp.
- Gateway chrome (`GatewayNav`) is outside the 36px/20px workbench contract;
  create a gateway token only once a second real consumer exists.
- Settings sheets and their drill-ins: row labels, interactive text and
  explanatory captions use `text-body`; values, chips and badges `text-label`;
  `text-caption` (10.5px) only for one uppercase eyebrow.

## Design charter

Before arranging workbench UI, read `docs/DESIGN-SYSTEM.md`, "Workbench
composition and motion": choose the fact or action that owns the screen and draw
its real object or causal relationship. Equal cards with correct tokens are not
a composition.

- The page is one rounded sheet on the window's frame (2026-12-28, "Colour"):
  inside it `--color-canvas` is the sheet and `--color-elevated` the step over
  it, so a page names grounds as before. The website keeps its darker values.
- Chrome is achromatic (2026-11-14): neutral surfaces and ink, a paper-white
  primary, hue-free selection and hover, one calm blue for links and focus. The
  `indigo` token names are historical; the map canvas keeps its indigo.
- Gradients, glass, glow, neon, bloom, animated backgrounds, scale hover,
  overshoot, bounce and further hues are allowed everywhere (`docs/DECISIONS.md`,
  "The expression bans are lifted"). Values ride tokens and their ramps: a
  missing one is minted with its first consumer, never a reason to skip the
  effect. Contrast floors and the reduced-motion equivalent still hold, and
  only a new hue names the fact it carries. The website is the exception
  (Motion).
- The pixel mascot's raster colours never
  become CSS tokens or UI colours (`docs/design/brand.md`).
- Signal tones are warning amber, error red and success emerald; success marks
  a real success state only.
- Hub amber `#d4b478` belongs to hub nodes and Layer 0 containers. The walked
  trail wears the starfield's ink and shows only while its popover is open. Gate:
  `tests/contract/map/footprint-trail-ink.contract.test.ts`.
- Kind colour is data: a small marker plus a label on a neutral surface. Colour
  alone may carry kind only in the map's kind light, whose legend names each
  hue. Bars use neutrals plus one indigo, separated by a 1px track gap.
- No coloured left-edge stripe on a new card or row ("No left-edge selection
  stripe" in `docs/DESIGN-SYSTEM.md`).
- Workflow categories differ by shape (active underline, planned dashed), not
  colour alone. Chrome selection is the neutral tint ladder; on the map, edge
  selection uses `--map-edge-selected` on both endpoints.

## One word per thing

One accurate word per thing. Canonical spellings live in
`tests/contract/copy/user-facing-vocabulary.contract.test.ts`; history is in
`docs/DECISIONS.md` (2026-08-25).

| Thing | Word in copy |
|---|---|
| The Markdown folder the person chose | the ontology-folder term; no synonym and no other product's coinage |
| The meaning graph inside it | the ontology; never the renderer's name |
| The screen that draws it | the map: the view, never the data |
| One node | the concept term; never "node" |
| A node's kind | a kind's display name; the file value where the file is edited |

`vault` stays in code, MCP and docs identifiers; a name such as
`validate_vault` is never reworded inside copy.

## Map and canvas

- Node click behaviour: `forbidden.md`. Focus, overview-first and scale rules:
  `docs/DESIGN-SYSTEM.md`, "Topology node focus & scale".
- Shape, radius, magnitude and count rules live only in "Node Spec". Keep
  `render/node-shapes.ts` and `shared/ui/ontology-node/map-kind-glyph.tsx` aligned
  (`node-kind-shape-parity` contract). Radii 30/17/11/7,
  `DOMAIN_HALF_EXTENT_RATIO`, and any bridge-node visual require reopening the
  map research through a `code-reviewer` with the `map-marks` lens. Full Flat is
  outside that ladder: its marks are `--map-graph-*` ("Map marks and ink").
- Canvas paint composites `source-over`. `globalCompositeOperation = "lighter"`
  is for a mark that is light itself (today the walked-path star and the
  dome's light). Restore the previous
  operation in the same function; a node carries at most one diffraction cross
  per frame.
- The WebGL2 light layer (`light/`) is light by construction: it draws no mark
  with identity, composites `plus-lighter` (licensed only there), and runs only
  for an event in Flat. Gate: `webgl-context-census`.
- Neural's three.js painter (`neural-gl/`) draws only the shared `NeuralFrame`
  the canvas painter draws: picking, names and the probe never read WebGL. A
  map holds one live WebGL context, so the light layer stands down while
  Neural paints, and a failed chunk, renderer, shader or context falls back to
  canvas 2D drawing the same frame.

## Absolute rules point to one source

The canonical Don'ts live in `docs/DESIGN-SYSTEM.md`, section "Absolute rules (Don'ts)".
`forbidden.md` carries the always-loaded subset. Do not copy them here;
`design-donts-parity.contract.test.ts` reconciles the `dont:` markers.

## Dimensional regularity

Cards in one row share a height. Repeated icon buttons, chips and fields use one
size step per role; a size difference must encode hierarchy or state. A control's
height picks its type (`docs/DESIGN-SYSTEM.md`, "Type follows height"): choose a
size, never a `text-*` step, on a primitive.

## Lint owns the value ramps

`eslint.config.mjs` (`no-restricted-syntax`) is the authority; document a new
rule and its lint enforcement in the same PR. In product code it blocks raw
`text-[Npx]`, `rounded-[Npx]`, leading and tracking values; hex and colour
functions outside tokens; shadows not built from elevation, docking, press,
surface or inset tokens; numeric `duration-*`; inline type, radius or shadow
literals; weights other than 400/510/560/650; Tailwind palette classes; z-index
20 and above without `--z-*`; repeated `cursor-pointer`; and hand-built disabled
states (`CONTROL_DISABLED_CLASS`).

Lint cannot see an unknown utility, which emits no CSS: an unknown type step
such as `text-large` renders 16px and only the `type-ramp-step-defined` contract
catches it. Spacing is deliberately unenforced; do not add unused spacing
tokens. Contract tests cover cross-file values, and `pnpm checks:changed`
names the ones a change reaches.

## Tokens and surfaces

- All colours go through CSS variables: `@theme` in `app/styles/tokens.css`,
  `:root` alpha in `base-root-alpha.css`, `--map-*` in `base-map-tokens.css`
  (parts `app/globals.css` imports). Declare translucent values in `:root` as well:
  Tailwind v4 may emit the utility without the root variable.
- Topology chrome dimensions, surfaces, shadows, radii, insets and panel motion
  use `--topology-*`; camera and drag timings are canvas values
  (`motion-physics.ts`, `--map-*`). A new clamp, shadow, easing or duration
  needs a token name and a product reason.
- Atlas ships no phone app; app surfaces carry no touch-only floor or tab-bar
  reserve. On the website, coarse-pointer targets come only from
  `@media (pointer: coarse)` and `--touch-target-min`, never viewport guesses.
- Never ship stacked floating panels, popup soup, tokenless positioning,
  non-blocking modals, or drag-only discovery. A new transient surface dismisses
  or recedes unrelated ones.
- Dark only: no light switch, `data-theme`, light-only tokens or light contrast
  branches; `index.html` and `SiteDocument.tsx` fix `color-scheme` to `dark`.

## Motion

- Motion is allowed broadly: slow, expressive, ambient, travelling and staggered
  motion, and hover that lifts, scales, tilts or glows. Three rules bind, in
  order: smoothness, reduced motion, named values (`docs/DESIGN-SYSTEM.md`,
  "Motion").
- Smooth means no frame interval above 50 ms while it runs; loops animate only
  `transform`, `translate`, `scale`, `rotate`, `opacity`, `filter` or
  `clip-path`, on the `<svg>` and never on a shape inside it, or a sprite
  stepped by `background-position` once its keyframe is listed in
  `PAINT_LICENSED` (a scripted `repeat: Infinity` loop lists its file in `SCRIPTED_LOOPS`; both in
  the `infinite-motion` contract); a layout property animates only as a
  one-shot reflow per input;
  the next input settles or retargets any motion; a moving value continues
  from the value last drawn, with no single-frame jump, measured per frame in
  the running product; the map draws no frame at
  rest; ambient and infinite motion pauses when hidden or offscreen, except
  loops that show running work, which the `infinite-motion` contract lists and
  which stop with the work. Ambient, decorative and character motion (Moru,
  `docs/design/brand.md`) has no time limit: it loops while visible and
  reduced motion stops it; the map's canvas ambience sleeps 30 s after the
  last input. The website's pages (`/overview`, `/download`, `/guide`,
  `/changelog`, the gateway chrome) carry rich motion graphics that show what
  Atlas does, by its real UI or a picture that says it is an example; light
  carries the claim, never decoration. A scene there plays once and rests, or
  keeps a stop control (WCAG 2.2.2), with a reduced-motion still and smoothness.
- A primitive owns an `app/styles/motion-*.css` part or a `src/shared/motion`
  module, a reduced equivalent, and a line in "Motion primitives". It needs no
  decision record.
- Durations are the `--motion-*` ramp (`pnpm design:tokens -- --prefix=--motion-`;
  JS `MOTION`); `--motion-fast` is the Tailwind default (omit the class). Hover
  and focus stay at or below `--motion-settle` (lint). Camera and drag timings
  are canvas-only. Duration and easing move as one family. A loop's period is a
  multiple of a step (`calc(var(--motion-base) * 24)`), not a new token.
- A new duration, easing or spring is a named token or `SPRING` entry with a
  line in `docs/DESIGN-SYSTEM.md`. DOM gets `springEasing()` at runtime; never
  type a `linear()` by hand (`motion-token-mirror`).
- Exits accelerate on `--motion-ease-exit` (JS `EXIT_TRANSITION`) under their own
  animation name; entries use `--motion-ease`, a `SPRING`, or
  `--motion-ease-place` for a figure that is set down. Only `-out` /
  `[data-state="closed"]` rules on a `*Out` keyframe may use the exit token,
  never a `transition:`, and only `src/shared/motion` imports
  `MOTION_EASE_EXIT` (`motion-token-mirror`, `exit-motion-restart` contracts).
- Reduced-motion alternatives live in the global override's cascade layer
  (`reduced-motion-equivalent` contract); ambient motion stands still.
- Surface swaps keep both frames briefly (`usePanelPresence`, `useSurfaceSwap`,
  `useSwapHeight`); exiting content is inert and pointer-disabled for one
  `EXIT_WINDOW_MS`.
- On a route change the old screen stands whole until the next can be drawn, which
  fades in over `--motion-fast`: never a bare frame (`pane-crossfade-entries.spec.ts`).
  It fades the live pane: WebKit keeps every picture a view transition draws.
- User-initiated zoom, pan and scroll keep their duration (WCAG 2.2 §2.3.3);
  only programmatic travel becomes immediate.
- Guidance, not gates: the attention winner moves first, one input reads as one
  event, and the loudest motion goes where it is rarest.
