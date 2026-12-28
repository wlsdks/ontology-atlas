import { useEffect, useLayoutEffect, useId, useRef, useState, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useSwapHeight } from '@/shared/lib/render-timing/use-presence';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { CloseButton } from '@/shared/ui/controls/close-button';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { FormFoot } from './FormFoot';
import { BranchRows } from './BranchRows';
import { PickProject, ProjectInHead } from './ProjectChoice';
import { RequestField } from './RequestField';
import { StartTiles } from './StartTiles';
import { useBranchList } from './use-branch-list';
import { useObstacle } from './use-obstacle';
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
  onClose?: () => void;
  onChooseFolder?: () => void;
  uncommittedOf?: (folder: string) => number | null;
  /** Under the form, and out of the way of the list of branches. */
  below?: ReactNode;
  nowMs: number;
}

/** What a new worktree is for, the branch it stands on, and who works in it. The same form in its window and on Work's empty page. */
export function NewWorktreeForm({ form, task, presses, titleId, makingSinceMs = null, onPress, onClose, onChooseFolder, uncommittedOf, below, nowMs }: NewWorktreeFormProps) {
  const t = useTranslations('workStatus.startWork');
  const obstacleId = useId();
  const request = useRef<HTMLTextAreaElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [hasPastedPicture, setHasPastedPicture] = useState(false);
  /** Who takes the focus once the list, or the menu of agents, is gone. */
  const focusNext = useRef<'request' | 'opener' | null>(null);
  const { box, edit, isMaking, place, projects, branches } = form;

  // The rows come in the foot's place, and the window grows or shrinks around them.
  const [isListOpen, setIsListOpen] = useState(false);
  const { hostRef, capture } = useSwapHeight(isListOpen);
  const list = useBranchList({
    branches,
    chosen: form.there?.reference ?? null,
    onTurn: capture,
    onChoose: (goesOnWith) => edit({ goesOnWith, preview: null }),
    onMakeNew: (branch) => edit({ goesOnWith: null, branch, preview: null }),
    onClosed: (by) => void (focusNext.current = by === 'choice' ? 'request' : 'opener'),
  });
  if (list.isOpen !== isListOpen) setIsListOpen(list.isOpen);
  useLayoutEffect(() => {
    if (isListOpen || focusNext.current === null) return;
    (focusNext.current === 'request' ? request : opener).current?.focus({ preventScroll: true });
    focusNext.current = null;
  }, [isListOpen, box.opensTerminalOnly]);

  useEffect(() => {
    const element = request.current;
    if (presses === 0 || !element) return;
    element.focus({ preventScroll: true });
    element.setSelectionRange(element.value.length, element.value.length);
  }, [presses]);

  const obstacle = useObstacle(form, { task, hasPastedPicture, onChooseFolder });
  const from = box.newBranch?.from ?? null;
  const onEnter = () => {
    if (!form.isWordless && form.canPress && !isMaking) onPress();
  };
  return (
    <div ref={hostRef} data-testid="work-box" aria-busy={isMaking || undefined} className="p-7">
      <div className={cn('mb-4.5 flex h-8 items-center justify-between gap-4', isMaking && '[&>h2]:opacity-55')}>
        <h2 id={titleId} className="flex-none text-display leading-display font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]">{t('new')}</h2>
        <span className="flex min-w-0 items-center gap-1">
          {projects && place === null ? null : <ProjectInHead place={place} name={form.name} projects={projects} isLocked={isMaking} onChoose={form.chooseProject} onChooseFolder={onChooseFolder} className={onClose ? undefined : '-mr-3'} />}
          {onClose ? <CloseButton label={t('closeWindow')} data-testid="new-worktree-close" className="-mr-2 flex-none" onClick={onClose} /> : null}
        </span>
      </div>
      <div className={cn(isMaking && 'opacity-55')}>
        <RequestField
          field={request}
          text={box.text}
          isLocked={isMaking}
          isUnread={box.opensTerminalOnly}
          onWrite={(text) => {
            setHasPastedPicture(false);
            edit({ text });
          }}
          onEnter={onEnter}
          onPastedPicture={() => setHasPastedPicture(true)}
        />
      </div>
      {projects && place === null ? <PickProject projects={projects} onChoose={form.chooseProject} /> : <StartTiles form={form} list={list} request={request} opener={opener} onEnter={onEnter} nowMs={nowMs} />}
      {list.isOpen ? (
        <BranchRows list={list} base={from?.name ?? null} remote={branches.remote} fetchedAtMs={from?.fetchedAt ?? null} uncommittedOf={uncommittedOf} nowMs={nowMs} />
      ) : (
        <>
          <RowDisclosure id={obstacleId} open={obstacle !== null} className="pt-4">
            {obstacle === null ? null : (
              <div data-testid="work-box-says" className="flex items-start gap-2.5 text-body leading-body">
                {obstacle.isFault ? <TriangleAlert size={ICON_SIZE.lg} aria-hidden className="mt-0.5 flex-none text-[color:var(--color-danger-text)]" /> : null}
                <div className="min-w-0 flex-1 break-keep">
                  <p role={obstacle.isFault ? 'alert' : undefined} className="text-[color:var(--color-text-primary)]">{obstacle.says}</p>
                  {obstacle.detail ? <div className="pt-1 text-[color:var(--color-text-secondary)]">{obstacle.detail}</div> : null}
                </div>
                {obstacle.door}
              </div>
            )}
          </RowDisclosure>
          <FormFoot form={form} isAgain={task?.phase.is === 'failed'} makingSinceMs={makingSinceMs} onAgentChosen={() => void (focusNext.current = 'request')} onPress={onPress} />
          {below}
        </>
      )}
    </div>
  );
}
