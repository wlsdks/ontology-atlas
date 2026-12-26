import { CircleHelp, ScanSearch } from 'lucide-react';

import type { Feature } from '@/shared/lib/features/feature';

import { checkedScope } from './model/check/checked-scope';
import { parseInvestigationPacket } from './model/investigation-record';

export const feature: Feature<'grayArea'> = {
  id: 'grayArea',
  map: {
    action: {
      labelKey: 'grayArea.entry',
      icons: { row: CircleHelp, chip: ScanSearch },
      offers: ({ documents }, docs) => checkedScope(documents, docs) !== null,
    },
    panel: () => import('./ui/GrayAreaPanel').then(({ GrayAreaPanel }) => GrayAreaPanel),
    keepsAnswerTo: (request) => parseInvestigationPacket(request) !== null,
  },
};
