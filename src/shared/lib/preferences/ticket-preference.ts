import { definePreference } from './preference-storage/define-preference';
import type { OnOffPreference } from './preference-storage/on-off-preference';

/** Whether Atlas writes a ticket as a task starts. */
export const ticketPreference = definePreference<'write' | 'leave'>({
  key: 'ontology-atlas:start-ticket:v1',
  values: ['write', 'leave'],
  fallback: 'write',
});

/** The same choice, in the same store, as the on or off that Settings draws. */
export const ticketOnOff: OnOffPreference = {
  key: ticketPreference.key,
  fallback: true,
  read: () => ticketPreference.read() === 'write',
  write: (writes) => ticketPreference.write(writes ? 'write' : 'leave'),
  reset: () => ticketPreference.write(ticketPreference.fallback),
  subscribe: ticketPreference.subscribe,
  use: () => ticketPreference.use() === 'write',
};
