const APPLE = /Mac|iPhone|iPad|iPod/;

/** How a hint writes the command key before the key it goes with: `⌘Enter`, or `Ctrl+Enter` elsewhere. */
export function commandKey(): string {
  return APPLE.test(navigator.platform || navigator.userAgent) ? "⌘" : "Ctrl+";
}
