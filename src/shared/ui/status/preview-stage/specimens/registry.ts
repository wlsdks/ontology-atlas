import type { ComponentType } from 'react';

import type { PreviewRun, PreviewTimeline } from '../preview-clock';
import { HARNESS_SCENE } from './harness-specimen';
import { WORKSHOP_SCENE } from './workshop-specimen';
import { HarnessSpecimen } from './HarnessSpecimen';
import { WorkshopSpecimen } from './WorkshopSpecimen';

export type SpecimenName = 'harness' | 'workshop';

/** Each screen's specimen and its choreography; a specimen draws only what its real screen draws. */
export const SPECIMENS: Record<SpecimenName, { Specimen: ComponentType<{ run: PreviewRun }>; timeline: PreviewTimeline }> = {
  harness: { Specimen: HarnessSpecimen, timeline: HARNESS_SCENE },
  workshop: { Specimen: WorkshopSpecimen, timeline: WORKSHOP_SCENE },
};
