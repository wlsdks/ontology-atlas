import { useEffect, useEffectEvent, useId, useRef, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useHasChanged } from '@/shared/motion/use-has-changed';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { agentOf, nextAgentPreference, taskAgentOf } from '@/shared/lib/started-work/task-agents';
import { CloseButton } from '@/shared/ui/controls/close-button';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { AgentsLink } from '../AgentsLink';
import { PickProject, ProjectInHead } from './ProjectChoice';
import { SentenceBox } from './SentenceBox';
import { useAgentInstalls } from './agent/use-agent-install';
import { useObstacle } from './use-obstacle';
import { useStartNote } from './use-start-note';
import type { WorktreeForm } from './use-worktree-form';

export interface NewWorktreeFormProps {
  form: WorktreeForm;
  /** The task that failed, which this form makes again. */
  task?: StartedTask;
  /** How often the person asked for this form; each time puts the caret in the request, and 0 leaves the focus alone. */
  presses: number;
  titleId?: string;
  /** Since when it is made, while it is. */
  makingSinceMs?: number | null;
  onPress: () => void;
  /** Closes the window it stands in; without one it is the page. */
  onClose?: () => void;
  onChooseFolder?: () => void;
  uncommittedOf?: (folder: string) => number | null;
  /** What the page shows under the form. */
  below?: (form: WorktreeForm) => ReactNode;
  nowMs: number;
}

/** While a folder waits for its first commit, which its terminal under the form makes. */
const ASK_AGAIN_MS = 3_000;

const TITLE_CLASS = 'text-display leading-display font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)] break-keep';

/** What a new task is for, the branch it stands on, and who works on it. The same form in its window and as Work's first page. */
export function NewWorktreeForm({ form, task, presses, titleId, makingSinceMs = null, onPress, onClose, onChooseFolder, uncommittedOf, below, nowMs }: NewWorktreeFormProps) {
  const t = useTranslations('workStatus.startWork');
  const obstacleId = useId();
  const request = useRef<HTMLTextAreaElement>(null);
  const { isMaking, place, projects } = form;

  useEffect(() => {
    const element = request.current;
    if (presses === 0 || !element) return;
    element.focus({ preventScroll: true });
    element.setSelectionRange(element.value.length, element.value.length);
  }, [presses]);

  const isOverTerminal = onClose === undefined;
  const obstacle = useObstacle(form, { task, isOverTerminal, onChooseFolder });
  const known = agentOf(form.box.agent);
  const installs = useAgentInstalls(place, (agent) => {
    form.taskAgents.readAgain();
    const came = taskAgentOf(agent);
    if (isMaking || came === null) return;
    nextAgentPreference.write(came);
    form.edit({ opensTerminalOnly: false, agent: came, preview: null });
  });
  const note = useStartNote(form, { isMaking: makingSinceMs !== null, isOverTerminal, installs, uncommittedOf });
  const noteWords = typeof note === 'string' ? note : '';
  const hasNoteChanged = useHasChanged(noteWords);
  const isUnplaced = projects !== null && place === null;
  const waitsForGit = form.hasNoCommit || form.refusal?.is === 'noRepository';
  const askAgain = useEffectEvent(form.askAgain);
  useEffect(() => {
    if (!waitsForGit) return undefined;
    let cancel: CancelDelay;
    const wait = () => {
      cancel = pollAgain(() => {
        if (!document.hidden) askAgain();
        wait();
      }, ASK_AGAIN_MS);
    };
    wait();
    return () => cancel();
  }, [waitsForGit]);
  // The only folder has no other to choose from, so its choice is the way to another one; a folder that cannot be used says so with that way.
  const choosesOther = onChooseFolder !== undefined && form.unusable === undefined;
  const projectInHead = isUnplaced ? null : <ProjectInHead place={place} name={form.name} projects={projects} isLocked={isMaking} onChoose={form.chooseProject} onChooseFolder={onChooseFolder} className={onClose ? undefined : '-mr-3'} />;
  return (
    <div data-testid="work-box" className="group/box" aria-busy={isMaking || undefined} onFocusCapture={waitsForGit ? form.askAgain : undefined}>
      {onClose ? (
        <div className="mb-4.5 flex h-8 items-center justify-between gap-4">
          <h2 id={titleId} className={TITLE_CLASS}>{t('new')}</h2>
          <span className="flex min-w-0 items-center gap-1">
            {projectInHead}
            <CloseButton label={t('closeWindow')} data-testid="new-worktree-close" className="-mr-2 flex-none" onClick={onClose} />
          </span>
        </div>
      ) : (
        <div className="mb-5">
          <h2 id={titleId} className={TITLE_CLASS}>{place === null || form.name === '' ? t(isUnplaced ? 'start.pick' : 'new') : t('start.heading', { project: form.name })}</h2>
          <div className="mt-1.5 flex min-h-6 items-center justify-between gap-4">
            {form.unusable === undefined && !waitsForGit ? <p className="break-keep text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{t(isUnplaced ? 'start.pickLead' : form.goesOn ? 'start.leadThere' : 'start.lead')}</p> : <span />}
            {projects || choosesOther ? <span className="flex-none">{projectInHead}</span> : null}
          </div>
        </div>
      )}
      <SentenceBox form={form} installs={installs} isOverTerminal={isOverTerminal} field={request} isAgain={task?.phase.is === 'failed'} makingSinceMs={makingSinceMs} uncommittedOf={uncommittedOf} onPress={onPress} nowMs={nowMs} />
      <RowDisclosure id={obstacleId} open={obstacle !== null} className="pt-3">
        {obstacle === null ? null : (
          <div data-testid="work-box-says" className="flex items-start gap-2.5 px-1 text-body leading-body">
            {obstacle.isFault ? <TriangleAlert size={ICON_SIZE.lg} aria-hidden className="mt-0.5 flex-none text-[color:var(--color-danger-text)]" /> : null}
            <div className="min-w-0 flex-1 break-keep">
              <p role={obstacle.isFault ? 'alert' : undefined} className="text-[color:var(--color-text-primary)]">{obstacle.says}</p>
              {obstacle.detail ? <div className="pt-1 text-[color:var(--color-text-secondary)]">{obstacle.detail}</div> : null}
            </div>
            {obstacle.door}
          </div>
        )}
      </RowDisclosure>
      {/* Over rows its place is kept: a line that comes at a press would move them under the hand. */}
      {note === null ? (below && !isUnplaced ? <div aria-hidden className="h-7.5" /> : null) : (
        <div className={cn('flex items-center gap-2.5 break-keep px-1 text-body leading-body text-[color:var(--color-text-secondary)]', below ? 'min-h-7.5 pt-2.5' : 'pt-3')}>
          {/* An open choice lies over it, and would leave its first and last letters beside itself. */}
          <div key={noteWords} data-testid="new-worktree-note" className={cn('group-has-[[aria-haspopup=dialog][aria-expanded=true]]/box:invisible', hasNoteChanged && 'motion-swap-in')}>{note}</div>
          {form.lacksAgent && known && !isMaking ? <AgentsLink door="setUp" runtime={known.id} /> : null}
        </div>
      )}
      {isUnplaced ? <PickProject projects={projects} onChoose={form.chooseProject} /> : below?.(form)}
    </div>
  );
}
