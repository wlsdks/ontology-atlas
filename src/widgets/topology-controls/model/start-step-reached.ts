import { useCallback, useSyncExternalStore } from 'react';

import { readStoredJson, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';
import { notifyPreferenceChange, subscribeToPreferenceChange } from '@/shared/lib/preferences/preference-storage/preference-change-event';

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
  folder: string | null,
  steps: readonly Step[],
): [Step | null, (step: Step) => void] {
  const stored = useSyncExternalStore(
    subscribeToPreferenceChange,
    () => (folder === null ? undefined : readReached()[folder]),
    () => undefined,
  );
  const reach = useCallback((step: Step) => {
    if (folder === null) return;
    writeStoredJson(REACHED_KEY, { ...readReached(), [folder]: step });
    notifyPreferenceChange();
  }, [folder]);
  return [steps.find((step) => step === stored) ?? null, reach];
}
