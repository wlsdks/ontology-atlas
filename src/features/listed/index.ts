import type { Feature } from '@/shared/lib/features/define-feature';

import * as listed from './list';

/** The features that stand in one folder each, in the order of their names. */
export const FEATURES: readonly Feature[] = Object.values(listed);
