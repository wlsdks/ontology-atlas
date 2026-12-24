import type { Feature } from '@/shared/lib/features/define-feature';

import * as listed from './list';

const byName: { readonly [Name in keyof typeof listed]: Feature<Name> } = listed;

/** The features that stand in one folder each, in the order of their names. */
export const FEATURES: readonly Feature[] = Object.values(byName);
