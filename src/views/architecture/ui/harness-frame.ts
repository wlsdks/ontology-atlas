/**
 * The Harness shell cannot box its content in `PAGE_FRAME`'s 1600px column (its title bar, toolbar
 * and docked inspector meet the pane edges), so the cap is paid as a gutter that puts the start line
 * where `PAGE_FRAME` would. `cqw` resolves against `HARNESS_FRAME_CONTAINER`, and so does the
 * inspector's width (`--harness-inspector-w`). Each tab's body is `HarnessPanes`.
 */
export const HARNESS_FRAME_CONTAINER = '@container/harness' as const;

export { HARNESS_GUTTER_X } from '@/shared/ui/layout/page-header-bar';
