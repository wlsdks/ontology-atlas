import { CircleHelp, ScanSearch } from 'lucide-react';

import type { Feature } from '@/shared/lib/features/feature';

import { checkedScope, lackingForCheck } from './model/check/checked-scope';
import { parseInvestigationPacket } from './model/investigation-record';

export const feature: Feature<'grayArea'> = {
  id: 'grayArea',
  map: {
    action: {
      labelKey: 'grayArea.entry',
      icons: { row: CircleHelp, chip: ScanSearch },
      offers: ({ documents }, docs) => checkedScope(documents, docs) !== null,
      lacks: ({ documents }, docs) => {
        const what = lackingForCheck(documents, docs);
        return what && `grayArea.lacks.${what}`;
      },
    },
    panel: () => import('./ui/GrayAreaPanel').then(({ GrayAreaPanel }) => GrayAreaPanel),
    keepsAnswerTo: (request) => parseInvestigationPacket(request) !== null,
  },
};
