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

const NAMES_ELSEWHERE: Readonly<Record<string, string>> = { "⌘": "Ctrl", "⌥": "Alt", "⇧": "Shift" };

/** What this system's keyboard prints on the key a Mac marks with `mark`. */
export function keyName(mark: string): string {
  return isApplePlatform() ? mark : (NAMES_ELSEWHERE[mark] ?? mark);
}
