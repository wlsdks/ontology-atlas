import { SquareTerminal } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { ProjectTabs as Tabs } from '../../../model/work/project-desk';
import { AgentMark } from '@/shared/ui/marks/service-marks/agent-mark';
import { projectDesk, startedPrograms, workDesk } from '../desk';
import { ofProject, webTabs } from '../web-desk';
import type { Startables } from './use-startables';
import type { PlaceWebTabs } from './use-web-tabs';
import { WorkTabs, type WorkTab } from './WorkTabs';

/** How a tab of a terminal reads: by what was started in it while that runs, else as the shell it is. */
export function useTerminalTab(): (id: string, number: number) => Pick<WorkTab, 'key' | 'name' | 'icon'> {
  const t = useTranslations('workStatus.startWork');
  const programs = useSyncExternalStore(startedPrograms.subscribe, startedPrograms.read);
  return (id, number) => {
    const program = programs.get(id)?.program;
    return {
      key: id,
      name: program?.name ?? (number === 1 ? t('terminal') : `${t('terminal')} ${number}`),
      icon: program?.agent ? <AgentMark tool={program.agent} /> : <SquareTerminal size={ICON_SIZE.md} />,
    };
  };
}

/** The terminals of the project's own folder, in the title bar while they fill the page. At its foot they have no tab, and one that `+` opens comes in large. */
export function ProjectTabs({ project, name, tabs: { tabs, shown, start }, isLarge, web, startables, idPrefix }: { project: string; name: string; tabs: Tabs; isLarge: boolean; web: PlaceWebTabs; startables: Startables | null; idPrefix: string }) {
  const t = useTranslations('workStatus.startWork');
  const tabOf = useTerminalTab();
  if (start === null) return null;
  return (
    <WorkTabs
      label={name}
      idPrefix={idPrefix}
      shown={web.shown?.id ?? shown ?? ''}
      tabs={[...(isLarge ? tabs : []).map(({ id, number }) => ({
        ...tabOf(id, number),
        testId: 'work-tab',
        said: projectDesk.terminal(id).status().hasEnded ? t('programFinished') : undefined,
        isClosable: true,
      })), ...(isLarge ? web.row : [])]}
      onChoose={(id) => (web.has(id) ? web.show(id) : projectDesk.choose(project, id))}
      onFocus={() => (webTabs.of(ofProject(project)).shown === null ? projectDesk.focus(project) : web.focus())}
      runsNothing={async (id) => web.has(id) || projectDesk.terminal(id).status().hasEnded || workDesk.runsNothing([id])}
      onClose={async (id) => (web.has(id) ? web.close(id) : projectDesk.close(project, id))}
      add={{ branch: start.branch, name, place: start.id, agents: startables?.agents ?? [], isProjectFolder: true, onOpen: (program) => {
        projectDesk.enlarge(project);
        void projectDesk.openTab(project, program);
      }, onBrowse: () => {
        projectDesk.enlarge(project);
        web.add();
      } }}
    />
  );
}
