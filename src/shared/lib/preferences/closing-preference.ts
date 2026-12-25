import { definePreference } from './preference-storage/define-preference';

/** What closing the window does: Atlas stays in the menu bar, or ends as it did before. */
export type ClosingChoice = 'stay' | 'quit';

export const CLOSING_CHOICES: readonly ClosingChoice[] = ['stay', 'quit'];

export const closingPreference = definePreference<ClosingChoice>({
  key: 'ontology-atlas:closing:v1',
  values: CLOSING_CHOICES,
  fallback: 'stay',
});
