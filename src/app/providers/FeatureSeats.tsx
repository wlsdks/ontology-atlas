import { useEffect } from 'react';

import { FEATURES } from '@/features/listed';
import { workRuns } from '@/features/work-run';
import { clearRetiredFeatureKeys } from '@/shared/lib/features/retired-feature-keys';
import { FeaturePart } from '@/shared/ui/features/feature-part';

/** Where the shell holds what a listed feature keeps on every screen. */
export function FeatureSeats() {
  useEffect(() => clearRetiredFeatureKeys(FEATURES.map((feature) => feature.id), import.meta.env.ATLAS_PUBLIC_RELEASE_VERSION ?? 'unknown'), []);
  return FEATURES.map(({ id, shell: Shell }) =>
    Shell ? (
      <FeaturePart key={id} id={id}>
        <Shell runs={workRuns} />
      </FeaturePart>
    ) : null,
  );
}
