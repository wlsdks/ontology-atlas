import { isTauri } from '@tauri-apps/api/core';
import type { PhysicalPosition } from '@tauri-apps/api/dpi';
import { listen, TauriEvent } from '@tauri-apps/api/event';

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
  function isInside({ x, y }: PhysicalPosition): boolean {
    const box = host.getBoundingClientRect();
    return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
  }
  // The events themselves, because the web view's own helper would need a wider permission for the window.
  const listening = [
    listen<{ position: PhysicalPosition }>(TauriEvent.DRAG_ENTER, ({ payload }) => over(isInside(payload.position))),
    listen<{ position: PhysicalPosition }>(TauriEvent.DRAG_OVER, ({ payload }) => over(isInside(payload.position))),
    listen(TauriEvent.DRAG_LEAVE, () => over(false)),
    listen<{ position: PhysicalPosition; paths: string[] }>(TauriEvent.DRAG_DROP, ({ payload }) => {
      over(false);
      if (isInside(payload.position) && payload.paths.length > 0) drop(droppedPathsText(payload.paths));
    }),
  ];
  return () => {
    for (const one of listening) void one.then((stop) => stop());
  };
}
