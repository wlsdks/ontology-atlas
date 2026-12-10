import type { ComponentType } from 'react';

import type { PreviewRun, PreviewTimeline } from '../preview-clock';
import type { SpecimenLayer } from './specimen-layer';
import { HARNESS_SCENE } from './harness-specimen';
import { MERGE_SCENE } from './merge-specimen';
import { WORKSHOP_SCENE } from './workshop-specimen';
import { HarnessSpecimen } from './HarnessSpecimen';
import { MergeSpecimen } from './MergeSpecimen';
import { WorkshopSpecimen } from './WorkshopSpecimen';

export type SpecimenName = 'merge' | 'harness' | 'workshop';

/** Each screen's specimen and its choreography; a specimen draws only what its real screen draws. */
export const SPECIMENS: Record<SpecimenName, { Specimen: ComponentType<{ run: PreviewRun; layer?: SpecimenLayer }>; timeline: PreviewTimeline }> = {
  merge: { Specimen: MergeSpecimen, timeline: MERGE_SCENE },
  harness: { Specimen: HarnessSpecimen, timeline: HARNESS_SCENE },
  workshop: { Specimen: WorkshopSpecimen, timeline: WORKSHOP_SCENE },
};
