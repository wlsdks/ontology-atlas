/**
 * The measurement specs: frame, motion and performance samples, scale, pixel placement and
 * geometry, and width, locale and text-size sweeps. They measure in Chromium what the Mac app
 * draws in WebKit, so a whole run leaves them out (`runsJourneysOnly` in
 * `playwright.config.ts`). They run when a change maps to them (`pnpm checks:changed` before merge,
 * a dispatch with `plan_from` after it), and every one runs in a whole run dispatched with
 * `measure`. Contrast is no drawing measurement and stays in the whole run with the journeys.
 *
 * `POST_MERGE_SPECS` is the whole list. Outside CI its specs run in two Playwright projects: those
 * that sample wall-clock time or frames one at a time, the rest with the run's worker count. Put a
 * spec that reads a clock, counts frames or waits out a measuring window in `TIMED_SPECS`, and a
 * doubtful one too.
 *
 * A spec here needs a check rule mapping it to the code it measures, or nothing would ever run it;
 * `e2e-suite-split.contract.test.ts` holds that, and keeps these lists, the projects and the
 * workflow in step. A new spec defaults to the journeys.
 */
export const TIMED_SPECS = [
  // Frame, motion and performance instruments sampling wall-clock time
  "map/camera/camera-transition.spec.ts",
  "map/neural/map-neural-grip.spec.ts",
  "map/flat-graph/map-flat-graph-scale.spec.ts",
  "map/flat-graph/map-flat-graph-star-motion.spec.ts",
  "map/frame-loop/map-frame-allocation.spec.ts",
  "map/hex-board/map-hex-frame-work.spec.ts",
  "map/frame-loop/map-hover-release.spec.ts",
  "map/frame-loop/map-sleep-frames.spec.ts",
  "app-shell/route-cycle-leak.spec.ts",
  "map/neural/map-neural-lit.spec.ts",
  "map/hex-board/map-hex-board.spec.ts",
  "app-shell/route-transition-input.spec.ts",
  "vault-session/door-stage-rest.spec.ts",
  "app-shell/settings-changed-frames.spec.ts",
  // Motion curves and frame samples on shared building blocks
  "motion/motion-disclosure.spec.ts",
  "design-audits/reduced-motion-first-frame.spec.ts",
  "motion-sampler.spec.ts",
  "map/frame-loop/map-layout-morph.spec.ts",
  // Download page animation, frame budgets and layout sweeps
  "gateway/download-scroll-budget.spec.ts",
  "gateway/download-still.spec.ts",
  // Performance, memory release and 2,000–10,000-concept folders
  "vault-session/vault-switch-release.spec.ts",
  "library/library-renderer-disposal.spec.ts",
  "map/map-open-folder-stays-named.spec.ts",
  // Hex board placement and glide
  "map/hex-board/map-hex-relief.spec.ts",
  // Map free-area and label placement
  "map/labels/map-label-collision.spec.ts",
  // Frames of one moving part of a screen
  "app-shell/page-header-meta-line.spec.ts",
  // Map drawing, camera and motion
  "map/analysis-workbench.spec.ts",
  "map/camera/map-pan-zoom-speed.spec.ts",
  "map/flat-graph/map-flat-graph.spec.ts",
  "map/flat-graph/map-flat-graph-deselect-refit.spec.ts",
  "map/flat-graph/map-flat-graph-domain-reach.spec.ts",
  "map/flat-graph/map-flat-graph-motion.spec.ts",
  "map/flat-graph/map-flat-graph-selection-frame.spec.ts",
  "map/frame-loop/map-first-open-assembly.spec.ts",
  "map/frame-loop/map-growth-replay.spec.ts",
  "map/frame-loop/map-navigation-wait.spec.ts",
  "map/neural/map-neural-impact.spec.ts",
  "map/neural/map-neural-painter.spec.ts",
  "map/neural/map-neural-turn-selected.spec.ts",
  "map/panels/concept-panel-first-screen.spec.ts",
  "vault-session/local-vault-route-identity.spec.ts",
  // Placement, widths and motion of single screens
  "app-shell/rail-stays-painted.spec.ts",
  "code-reader-motion.spec.ts",
  "work-status-pulse.spec.ts",
] as const;


/** Measurements of placement, width, locale and text size: they read a screen at rest, so other workers cannot skew them. */
export const UNTIMED_SPECS = [
  // Every route or screen at each width, locale and text size
  "gray-area/text-scale.spec.ts",
  "design-audits/overflow-sweep.spec.ts",
  "design-audits/responsive-overflow-audit.spec.ts",
  "typography/cjk-locale-sweep.spec.ts",
  "typography/cjk-font-fallback.spec.ts",
  "settings/settings-reading.spec.ts",
  "automations/automation-builder-widths.spec.ts",
  // Long lists that draw only the rows in view
  "unknowns/unknowns-list-window.spec.ts",
  "organization/organization-list-window.spec.ts",
  // Placement and geometry of single screens, read at rest
  "library/answers/library-question-desk.spec.ts",
  "git/git-track-geometry.spec.ts",
  "app-shell/rail-destinations.spec.ts",
  "design-audits/document-scroll-lock.spec.ts",
  "design-audits/work-card-meaning.spec.ts",
  "design-audits/work-card-seat.spec.ts",
  "projects/project-brief-page.spec.ts",
  // The probe the geometry audits share
  "design-audits/ui-audit-probe.spec.ts",
  // Map placement and picking, read once the map rests
  "map/agent-built-map.spec.ts",
  "map/chrome/map-trail.spec.ts",
  "map/chrome/map-utility-tiles-pressable.spec.ts",
  "map/flat-graph/map-flat-graph-domain-open.spec.ts",
  "map/neural/map-neural-edge-picking.spec.ts",
] as const;

export const POST_MERGE_SPECS = [...TIMED_SPECS, ...UNTIMED_SPECS] as const;
