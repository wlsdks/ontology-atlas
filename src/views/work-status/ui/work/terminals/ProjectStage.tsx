import { useEffect } from 'react';
import { useTranslations } from 'use-intl';

import { ReadFailedStage } from '@/shared/ui/status/read-failed-stage';

import type { ProjectTabs } from '../../../model/work/project-desk';
import { projectDesk } from '../desk';
import { StageStrip } from '../StageStrip';
import { useRefusalWords } from '../use-refusal-words';
import { PlainTerminal } from './PlainTerminal';
import { StartLines } from './StartLines';
import type { Startables } from './use-startables';

/** The project's own folder: the terminal of the chosen tab. The first one opens by itself, for whoever comes to type. */
export function ProjectStage({ project, name, tabs: { start, tabs, shown, startsIn, refusal }, startables, nameOf, idPrefix, onLeave }: { project: string; name: string; tabs: ProjectTabs; startables: Startables | null; nameOf: (id: string) => string; idPrefix: string; onLeave: () => void }) {
  const t = useTranslations('workStatus.startWork');
  const wordsOf = useRefusalWords();
  useEffect(() => void projectDesk.arrive(project), [project]);
  // What is dictated, pasted or dropped there is no key.
  const takeLines = () => projectDesk.takeStartLines(project);
  return (
    <section aria-label={name} data-testid="work-project" className="flex min-h-0 min-w-0 flex-1 flex-col bg-(--terminal-ground)" onInputCapture={takeLines} onPasteCapture={takeLines} onDropCapture={takeLines}>
      {shown !== null && tabs.some(({ id }) => id === shown) ? (
        <PlainTerminal key={shown} id={shown} terminal={projectDesk.terminal(shown)} name={`${name}, ${nameOf(shown)}`} idPrefix={idPrefix} onLeave={onLeave} className="[--terminal-inset-y:20px] [--terminal-inset:28px]">
          {startsIn === shown ? <StartLines terminal={projectDesk.terminal(shown)} startables={startables} onStart={(program) => void projectDesk.startHere(project, program)} /> : null}
        </PlainTerminal>
      ) : refusal ? (
        <ReadFailedStage data-testid="work-shell-failed" title={t('tabs.failed')} body={refusal.is === 'noTerminal' ? refusal.reason : wordsOf(refusal)} action={{ label: t('tabs.restart'), testId: 'work-shell-restart', onClick: () => { projectDesk.focus(project); void projectDesk.arrive(project); } }} />
      ) : null}
      {start?.isAccountUnknown && tabs.length > 0 ? <StageStrip testId="work-account-unknown" text={t('tabs.accountUnknownHere')} /> : null}
      {refusal && tabs.length > 0 ? <StageStrip testId="work-refused" text={wordsOf(refusal)} /> : null}
    </section>
  );
}
