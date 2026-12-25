const APPLE = /Mac|iPhone|iPad|iPod/;

export function isApplePlatform(): boolean {
  return APPLE.test(navigator.platform || navigator.userAgent);
}

/** Whether a press holds the key this system gives commands with. */
export function holdsCommandKey(event: Pick<MouseEvent, "metaKey" | "ctrlKey">): boolean {
  return isApplePlatform() ? event.metaKey : event.ctrlKey;
}

/** How a hint writes the command key before the key it goes with: `⌘Enter`, or `Ctrl+Enter` elsewhere. */
export function commandKey(): string {
  return isApplePlatform() ? "⌘" : "Ctrl+";
}
