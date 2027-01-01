import { onOffPreference } from "./preference-storage/on-off-preference";

/**
 * Off by default: an agent's Markdown write inside the opened folder applies without a card, and
 * undo restores it. On, every agent write waits for the person's answer, as before 2026-11-29.
 * Read at each request, so a turn already running follows the switch from its next write.
 */
export const askBeforeEveryWrite = onOffPreference("atlas.agents.askBeforeEveryWrite", false);
export const {
  read: readAskBeforeEveryWrite,
  write: writeAskBeforeEveryWrite,
  use: useAskBeforeEveryWrite,
} = askBeforeEveryWrite;
