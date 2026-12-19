/**
 * Runs `callback` once the frame being drawn has painted: the second frame callback starts after the
 * first frame reached the screen. Serves a cover that must be seen before heavy work takes the main
 * thread (the map navigation's waiting cover before the map mounts). In a hidden tab it waits until
 * the tab is shown, as painting does.
 */
export function afterPaint(callback: () => void): void {
  requestAnimationFrame(() => requestAnimationFrame(callback));
}
