import { useEffect } from 'react';

import { FEATURES } from '@/features/listed';
import { workRuns } from '@/features/work-run';
import { clearRetiredFeatureKeys } from '@/shared/lib/features/retired-feature-keys';

/** Where the shell holds what a listed feature keeps on every screen. */
export function FeatureSeats() {
  useEffect(() => clearRetiredFeatureKeys(FEATURES.map((feature) => feature.id)), []);
  return FEATURES.map(({ id, shell: Shell }) => (Shell ? <Shell key={id} runs={workRuns} /> : null));
}
