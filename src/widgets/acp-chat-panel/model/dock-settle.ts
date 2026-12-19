/**
 * When a dock counts as open although no transition said so. Outlasts `--agent-panel-reflow-duration`
 * (260ms), so a running transition still ends first. One never ends in a window behind another, and none
 * starts while the launch cover keeps the app still (`base-motion.css`); without this the conversation
 * would wait for its session forever.
 */
export const DOCK_SETTLE_FALLBACK_MS = 400;

/**
 * Whether `element`'s `property` is moving under a CSS transition now. Read in a layout effect after
 * the commit that changed the width, it says whether a `transitionend` will come: when none runs
 * (reduced motion, the launch cover holding motion still, no change), the dock has already landed.
 */
export function dockReflowRunning(element: Element | null, property = 'width'): boolean {
  if (!element || typeof element.getAnimations !== 'function') return false;
  return element.getAnimations().some((animation) => (animation as Animation & { transitionProperty?: string }).transitionProperty === property);
}
