import { definePreference } from '@/shared/lib/preferences/preference-storage/define-preference';

/** Whether a new task is asked to report what it left out and did not check. */
export const reportPreference = definePreference<'ask' | 'leave'>({
  key: 'ontology-atlas:work-report:v1',
  values: ['ask', 'leave'],
  fallback: 'ask',
});
