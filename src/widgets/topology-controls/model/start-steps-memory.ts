import { useCallback, useSyncExternalStore } from 'react';

import { readStoredJson, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';
import { notifyPreferenceChange, subscribeToPreferenceChange } from '@/shared/lib/preferences/preference-storage/preference-change-event';

/**
 * Whether the first-steps card was dismissed in a folder, per session: "later" means not now, not
 * never. Reuses the first-run-starter card's read and write so one policy is implemented once.
 */
const DISMISSED_KEY = 'demo:vault-start-steps-dismissed:v1';

export function startStepsDismissedKey(folderRoot: string | null): string {
  return folderRoot === null ? DISMISSED_KEY : `${DISMISSED_KEY}:${folderRoot}`;
}

/**
 * The step a person reached in each folder, on this computer, so a skipped step is not asked again
 * after another screen or a quit. One JSON object keyed by the folder's root path.
 */
const REACHED_KEY = 'ontology-atlas:start-step:v1';

function readReached(): Record<string, unknown> {
  const parsed = readStoredJson(REACHED_KEY);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
}

export function useReachedStartStep<Step extends string>(
  folderRoot: string | null,
  steps: readonly Step[],
): [Step | null, (step: Step) => void] {
  const stored = useSyncExternalStore(
    subscribeToPreferenceChange,
    () => (folderRoot === null ? undefined : readReached()[folderRoot]),
    () => undefined,
  );
  const reach = useCallback((step: Step) => {
    if (folderRoot === null) return;
    writeStoredJson(REACHED_KEY, { ...readReached(), [folderRoot]: step });
    notifyPreferenceChange();
  }, [folderRoot]);
  return [steps.find((step) => step === stored) ?? null, reach];
}
