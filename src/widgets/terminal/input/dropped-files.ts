import { getCurrentWebview } from '@tauri-apps/api/webview';
import { isTauri } from '@tauri-apps/api/core';

/** A path as one word of the shell's line, whatever is in it. */
function shellWord(path: string): string {
  return /^[\w@%+=:,./~\-\p{L}\p{M}\p{N}]+$/u.test(path) ? path : `'${path.replaceAll("'", `'\\''`)}'`;
}

/** Dropped files as the words a person would have typed, each followed by a space, so another can follow. */
export function droppedPathsText(paths: readonly string[]): string {
  return paths.map((path) => `${shellWord(path)} `).join('');
}

export type DroppedFilesHandlers = { over: (isOver: boolean) => void; drop: (text: string) => void };

/** Files dragged onto `host`. The window reports a drop with its place, so a drop beside `host` is not taken. */
export function watchDroppedFiles(host: HTMLElement, { over, drop }: DroppedFilesHandlers): () => void {
  if (!isTauri()) return () => {};
  // Tauri names the position physical, but on macOS the web view reports it in points, as CSS counts.
  function isInside({ x, y }: { x: number; y: number }): boolean {
    const box = host.getBoundingClientRect();
    return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
  }
  const listening = getCurrentWebview().onDragDropEvent(({ payload }) => {
    if (payload.type === 'leave') return over(false);
    const inside = isInside(payload.position);
    over(inside && payload.type !== 'drop');
    if (inside && payload.type === 'drop' && payload.paths.length > 0) drop(droppedPathsText(payload.paths));
  });
  return () => void listening.then((stop) => stop());
}
