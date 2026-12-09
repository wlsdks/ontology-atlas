import { useTranslations } from 'use-intl';

import {
  chooseCompileBrain,
  useCompileBrain,
  type CompileBrain,
} from '@/shared/lib/preferences/compile-brain-preference';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

import { SettingsGroup, SettingsRow } from '../settings-primitives';

const BRAINS: readonly CompileBrain[] = ['agent', 'local'];

/** The model the Wiki writes its pages with when this computer offers two, as its own picker sets it. */
export function LibraryPane() {
  const t = useTranslations('settingsGathered');
  const brain = useCompileBrain();
  return (
    <SettingsGroup label={t('library.compileGroup')} testId="app-settings-library-compile-group">
      <SettingsRow
        settingId="compile-brain"
        testId="app-settings-compile-brain-row"
        label={t('library.brainLabel')}
        caption={t('library.brainCaption')}
        control={
          <SegmentedControl
            ariaLabel={t('library.brainLabel')}
            value={brain}
            onChange={chooseCompileBrain}
            testId="app-settings-compile-brain"
            options={BRAINS.map((choice) => ({
              value: choice,
              label: t(choice === 'agent' ? 'library.brainAgent' : 'library.brainLocal'),
              testId: `app-settings-compile-brain-${choice}`,
            }))}
          />
        }
      />
    </SettingsGroup>
  );
}
