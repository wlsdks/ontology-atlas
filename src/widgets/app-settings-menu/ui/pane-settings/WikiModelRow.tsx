import { useTranslations } from 'use-intl';

import {
  chooseCompileBrain,
  useCompileBrain,
  type CompileBrain,
} from '@/shared/lib/preferences/compile-brain-preference';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

import { SettingsRow } from '../settings-primitives';

const BRAINS: readonly CompileBrain[] = ['agent', 'local'];

/** The model the Wiki writes its pages with when this computer offers two, as its own picker sets it. */
export function WikiModelRow() {
  const t = useTranslations('settingsGathered.library');
  const brain = useCompileBrain();
  return (
    <SettingsRow
      settingId="compile-brain"
      testId="app-settings-compile-brain-row"
      label={t('brainLabel')}
      caption={t('brainCaption')}
      control={
        <SegmentedControl
          ariaLabel={t('brainLabel')}
          value={brain}
          onChange={chooseCompileBrain}
          testId="app-settings-compile-brain"
          options={BRAINS.map((choice) => ({
            value: choice,
            label: t(choice === 'agent' ? 'brainAgent' : 'brainLocal'),
            testId: `app-settings-compile-brain-${choice}`,
          }))}
        />
      }
    />
  );
}
