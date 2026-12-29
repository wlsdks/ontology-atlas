import { useTranslations } from 'use-intl';

import type { SettingsSectionId } from '@/shared/lib/settings/settings-entry';

import { AgentActivitySettings } from '../agent-setup/AgentActivitySettings';
import { FeatureSettings } from '../FeatureSettings';
import { SettingsPaneHead } from '../settings-primitives';
import { AboutPane } from './AboutPane';
import { AgentsPane } from './AgentsPane';
import { MapPane, type MapPaneScreenControls } from './MapPane';
import { NewTaskFileNote, NewTaskPane } from './NewTaskPane';
import { PrivacyLead, PrivacyPane } from './PrivacyPane';
import { ScreenPane } from './ScreenPane';
import { ShortcutsPane } from './ShortcutsPane';
import { WorkspacePane } from './WorkspacePane';

interface SectionPaneProps {
  section: Exclude<SettingsSectionId, 'terminal'>;
  mode: 'no-folder' | 'local';
  screenControls?: MapPaneScreenControls;
  onArrive: () => void;
  onClose: (returnFocus?: boolean) => void;
  onLeave: () => void;
  onLocaleSwitchStart: (locale: string) => void;
  onShowSection: (section: SettingsSectionId) => void;
}

function Rows({ section, mode, screenControls, onArrive, onClose, onLeave, onLocaleSwitchStart, onShowSection }: SectionPaneProps) {
  switch (section) {
    case 'screen': return <ScreenPane onClose={onClose} onLocaleSwitchStart={onLocaleSwitchStart} />;
    case 'map': return <MapPane screenControls={screenControls} onClose={onClose} />;
    case 'shortcuts': return <ShortcutsPane />;
    case 'newTask': return <NewTaskPane onArrive={onArrive} />;
    case 'notify': return <AgentActivitySettings />;
    case 'agents': return <AgentsPane onClose={onLeave} />;
    case 'privacy': return <PrivacyPane onShowSection={onShowSection} onClose={onLeave} />;
    case 'workspace': return <WorkspacePane mode={mode} onClose={onLeave} />;
    case 'about': return <AboutPane onLeave={onLeave} />;
  }
}

/** One section of Settings, whole. It is loaded with the sheet and not with the app: no screen draws it before a press. */
export default function SectionPane(props: SectionPaneProps) {
  const t = useTranslations('nav.settingsMenu');
  const { section, onArrive } = props;
  return (
    <>
      <SettingsPaneHead
        testId="app-settings-pane-head"
        title={t(`section.${section}`)}
        description={t(`sectionPurpose.${section}`)}
        note={section === 'privacy' ? <PrivacyLead /> : section === 'newTask' ? <NewTaskFileNote /> : undefined}
      />
      <Rows {...props} />
      <FeatureSettings section={section} onArrive={onArrive} />
    </>
  );
}
