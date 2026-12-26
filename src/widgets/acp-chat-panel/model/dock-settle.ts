/**
 * When a dock counts as open although no transition said so. Outlasts `--agent-panel-reflow-duration`
 * (260ms), so a running transition still ends first. One never ends in a window behind another, and none
 * starts while the launch cover keeps the app still (`base-motion.css`); without this the conversation
 * would wait for its session forever.
 */
export const DOCK_SETTLE_FALLBACK_MS = 400;
