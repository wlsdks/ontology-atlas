import { useEffect, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { sizeBeforeDrawn } from '@/features/terminal';
import { cn } from '@/shared/lib/cn';
import { ReadFailedStage } from '@/shared/ui/status/read-failed-stage';

import type { ProjectTabs } from '../../../model/work/project-desk';
import type { Startable } from '../../../model/work/started-programs';
import { projectDesk } from '../desk';
import { StageStrip } from '../StageStrip';
import { useRefusalWords } from '../use-refusal-words';
import { ofProject, webTabs } from '../web-desk';
import { PlainTerminal } from './PlainTerminal';
import { StartLines } from './StartLines';
import { TerminalFootHead } from './TerminalFootHead';
import type { Startables } from './use-startables';

export interface ProjectStageProps {
  project: string;
  name: string;
  tabs: ProjectTabs;
  /** Over the whole page with its tabs, or at the foot of the page a task starts on. */
  isLarge: boolean;
  startables: Startables | null;
  nameOf: (id: string) => string;
  idPrefix: string;
  onLeave: () => void;
}

/**
 * The project's own folder: the terminal of the chosen tab. The first one opens by itself, for whoever comes to type.
 * It stays drawn while it grows or shrinks, so the shell and what stands in it are the same.
 */
export function ProjectStage({ project, name, tabs: { start, tabs, shown, startsIn, refusal }, isLarge, startables, nameOf, idPrefix, onLeave }: ProjectStageProps) {
  const t = useTranslations('workStatus.startWork');
  const wordsOf = useRefusalWords();
  const stage = useRef<HTMLElement | null>(null);
  const arrive = () => void projectDesk.arrive(project, sizeBeforeDrawn(stage.current?.clientWidth ?? 0));
  useEffect(arrive, [project]);
  // What is dictated, pasted or dropped there is no key.
  const takeLines = () => projectDesk.takeStartLines(project);
  /** This terminal fills the page, in front of the project's browser tabs. */
  const comesLarge = () => {
    webTabs.show(ofProject(project), null);
    projectDesk.enlarge(project);
  };
  const enlarge = () => {
    comesLarge();
    projectDesk.focus(project);
  };
  const startFromFoot = (program: Startable) => {
    comesLarge();
    void (startsIn !== null && startsIn === shown ? projectDesk.startHere(project, program) : projectDesk.openTab(project, program));
  };
  return (
    <section ref={stage} aria-label={name} data-testid="work-project" data-large={isLarge || undefined} className={cn('@container flex min-w-0 flex-col bg-(--terminal-ground)', isLarge ? 'min-h-0 flex-1' : 'h-47 flex-none border-t border-[color:var(--color-border-strong)]')} onInputCapture={takeLines} onPasteCapture={takeLines} onDropCapture={takeLines}>
      {isLarge ? null : <TerminalFootHead startables={startables} onStart={startFromFoot} onEnlarge={enlarge} />}
      {shown !== null && tabs.some(({ id }) => id === shown) ? (
        <PlainTerminal key={shown} id={shown} terminal={projectDesk.terminal(shown)} name={`${name}, ${nameOf(shown)}`} idPrefix={isLarge ? idPrefix : null} onLeave={onLeave} className={isLarge ? '[--terminal-inset-y:20px] [--terminal-inset:28px]' : '[--terminal-inset-y:4px] [--terminal-inset:16px]'}>
          {isLarge && startsIn === shown ? <StartLines terminal={projectDesk.terminal(shown)} startables={startables} onStart={(program) => void projectDesk.startHere(project, program)} /> : null}
        </PlainTerminal>
      ) : refusal ? (
        <ReadFailedStage data-testid="work-shell-failed" title={t('tabs.failed')} body={refusal.is === 'noTerminal' ? refusal.reason : wordsOf(refusal)} action={{ label: t('tabs.restart'), testId: 'work-shell-restart', onClick: () => { projectDesk.focus(project); arrive(); } }} />
      ) : null}
      {isLarge && start?.isAccountUnknown && tabs.length > 0 ? <StageStrip testId="work-account-unknown" text={t('tabs.accountUnknownHere')} /> : null}
      {refusal && tabs.length > 0 ? <StageStrip testId="work-refused" text={wordsOf(refusal)} /> : null}
    </section>
  );
}
