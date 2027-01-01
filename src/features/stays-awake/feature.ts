import { staysAfterClosing } from '@/shared/lib/desktop-shell/stays-after-closing';
import type { Feature } from '@/shared/lib/features/feature';

import { keepsAwake } from './model/keeps-awake';
import { KeepsAwake } from './ui/KeepsAwake';

export const feature: Feature<'staysAwake'> = {
  id: 'staysAwake',
  shell: KeepsAwake,
  settings: {
    section: 'screen',
    rows: [
      {
        id: 'staysAwake.on',
        labelKey: 'staysAwake.label',
        captionKey: 'staysAwake.caption',
        keywordsKey: 'staysAwake.keywords',
        onOff: keepsAwake,
        // Only a Mac has the menu bar item that knows which agents work.
        available: staysAfterClosing,
      },
    ],
  },
};
