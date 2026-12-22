import { parseStoredJson, readStoredText, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';

/**
 * The folders whose first-steps card the person skipped or finished, by the open folder's path, so
 * passing it in one folder never hides it in the next and a restart does not ask again.
 */
const START_STEPS_SKIPPED_KEY = 'ontology-atlas:start-steps-skipped-folders:v1';

function skippedFolders(): string[] {
  const parsed = parseStoredJson(readStoredText(START_STEPS_SKIPPED_KEY) ?? '[]');
  return Array.isArray(parsed) ? parsed.filter((folder): folder is string => typeof folder === 'string') : [];
}

export function startStepsSkipped(folder: string | null): boolean {
  return folder !== null && skippedFolders().includes(folder);
}

export function skipStartSteps(folder: string | null): void {
  if (folder !== null && !startStepsSkipped(folder)) writeStoredJson(START_STEPS_SKIPPED_KEY, [...skippedFolders(), folder]);
}
