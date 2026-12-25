import { definePreference } from './preference-storage/define-preference';

/** Whether the app keeps its search index: held in localStorage and sent with every command; off means no index files exist. */
export const vaultIndexPreference = definePreference({
  key: 'ontology-atlas:vault-index:v1',
  values: ['on', 'off'] as const,
  fallback: 'on',
});
