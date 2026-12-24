import { readFileSync } from 'node:fs';

/** The measured seconds of each test file, keyed `project:path`, which `pnpm unit:durations` rewrites. */
export const DURATIONS = new URL('../data/vitest-file-durations.json', import.meta.url);

/** The weights, or none when the file is unreadable. Apart from the sequencer, so the planner reads them before any install. */
export function readDurations(url = DURATIONS) {
  try {
    const parsed = JSON.parse(readFileSync(url, 'utf8'));
    return parsed && typeof parsed.files === 'object' && parsed.files ? parsed.files : {};
  } catch {
    return {};
  }
}
