import { definePreference } from './preference-storage/define-preference';
import type { OnOffPreference } from './preference-storage/on-off-preference';

/** Whether a new task is asked to report what it left out and did not check. */
export const reportPreference = definePreference<'ask' | 'leave'>({
  key: 'ontology-atlas:work-report:v1',
  values: ['ask', 'leave'],
  fallback: 'ask',
});

/** The same choice, in the same store, as the on or off that Settings draws. */
export const reportOnOff: OnOffPreference = {
  key: reportPreference.key,
  fallback: true,
  read: () => reportPreference.read() === 'ask',
  write: (asks) => reportPreference.write(asks ? 'ask' : 'leave'),
  reset: () => reportPreference.write(reportPreference.fallback),
  subscribe: reportPreference.subscribe,
  use: () => reportPreference.use() === 'ask',
};
