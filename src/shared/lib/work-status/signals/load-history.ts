import type { LoadRead } from '../tauri-work-status';

/**
 * The hour of load samples the page keeps, fed by each answer of the existing 5-second read. Not
 * kept yet: a sample is dropped here, and the trend form draws nothing
 * (`docs/specs/2026-12-09-workshop-tower.md`, "The hour is honest").
 */
export function recordLoadSample(_root: string, _read: LoadRead, _atMs: number): void {
  return undefined;
}
