import type { ScreenContextSnapshot } from './agent-turn';

/** A screen with nothing selected, no lens, no project and no recent change. */
export const EMPTY_SCREEN_CONTEXT: ScreenContextSnapshot = {
  focusedSlug: null,
  focusedTitle: null,
  focusedKind: null,
  lenses: [],
  projectTitle: null,
  visibleNodeCount: 0,
  recentChanges: [],
};
