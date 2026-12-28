import { onOffPreference } from './preference-storage/on-off-preference';

/** On by default: how much of a plan is left is what a person with agents at work asks next. Off has nobody asked. */
export const planUsePreference = onOffPreference('atlas.menuBar.planUse', true);
