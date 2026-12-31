import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { File, FileText, GitCommitHorizontal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { call } from '@/shared/lib/atlas-client/call';
import { fileManager } from '@/shared/lib/desktop-shell/file-manager';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { Button } from '@/shared/ui';
import { Checkbox } from '@/shared/ui/fields/checkbox';

import { PUT_BACK_WITHIN_MS, type Removal } from '../../../model/work/off-the-list';
import { isOpen } from '../../../model/work/task-terminals';
import { runsAgent } from '@/widgets/work-monitor';
import { taskFolders, workDesk } from '../desk';
import { isTidiedAway, lostPlaceOf } from '../use-place-words';
import { useRefusalWords } from '../use-refusal-words';
import { Band, Fact, Names, Why } from '../worktree-card/card-parts';
import { useFolderFacts } from '../worktree-card/use-folder-facts';
import { usePressWords } from '../worktree-card/use-press-words';
import { useBranchFacts } from './use-branch-facts';

/** Cleared away whole; its branch may be open in another folder since. */
const isClearedFor = (task: StartedTask): boolean => isTidiedAway(task) || (task.tidied !== null && task.place?.is === 'moved');

/** Its folder stands whole or was cleared away whole. One whose files are half back keeps them first. */
export const isRemovable = (task: StartedTask): boolean => task.phase.is === 'ready' && (isClearedFor(task) || (lostPlaceOf(task) === null && task.tidied === null));

interface RemoveQuestionProps {
  task: StartedTask;
  onStay: () => void;
  /** A press elsewhere, which keeps the keyboard. */
  onAway?: () => void;
  className?: string;
}

/** Whether a task is deleted, with all that goes with it by name, and whether its branch may stay. It stays open until the task is off the list, or says why it is not. */
export function RemoveQuestion({ task, onStay, onAway, className }: RemoveQuestionProps) {
  const t = useTranslations('workStatus.removal');
  const card = useTranslations('workStatus.worktreeCard');
  const sentenceOf = useFailureSentence();
  const pressWords = usePressWords();
  const refusalWords = useRefusalWords();
  const [keeps, setKeeps] = useState<boolean | null>(null);
  const [presses, setPresses] = useState(0);
  const [isBusy, setIsBusy] = useState(false);
  const [ended, setEnded] = useState<Removal | null>(null);
  const isCleared = task.tidied !== null;
  // Not again while the press runs, whose own end of the agent changes the answer.
  const read = useFolderFacts(task.id, isCleared && !isBusy ? null : `${presses}`);
  const refs = useBranchFacts(task.id, `${presses}`);
  const press = useSyncExternalStore(taskFolders.subscribe, taskFolders.read).get(task.id);
  const { refusal } = useSyncExternalStore(workDesk.subscribe, workDesk.read);

  const box = useRef<HTMLDivElement>(null);
  const stay = useRef<HTMLButtonElement>(null);
  useEffect(() => stay.current?.focus({ preventScroll: true }), []);
  useEscapeLayer({ open: true, onEscape: onStay, within: [box] });
  const away = useLatestRef(onAway);
  useEffect(() => {
    const onPress = ({ target }: PointerEvent) => {
      if (target instanceof Node && !box.current?.contains(target)) away.current?.();
    };
    window.addEventListener('pointerdown', onPress);
    return () => window.removeEventListener('pointerdown', onPress);
  }, [away]);

  const facts = read.is === 'read' ? read.facts : null;
  const branch = refs.is === 'read' ? refs.facts.branch : null;
  const isRead = refs.is !== 'reads' && (isCleared || read.is !== 'reads');
  const mayGo = branch?.kind === 'goes' ? branch : null;
  // One that Atlas did not make is the person's own, and goes only where they say so.
  const keepsBranch = keeps ?? (mayGo !== null && !mayGo.isMadeHere);
  const failed = refs.is === 'failed' ? refs : !isCleared && read.is === 'failed' ? read : null;
  const frame = (children: ReactNode) => <div ref={box} role="alertdialog" aria-labelledby={`remove-${task.id}`} data-testid="work-remove-ask" className={cn('overflow-hidden', className)}>{children}</div>;
  const title = (words: string) => <h2 id={`remove-${task.id}`} className="text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{words}</h2>;
  const foot = 'flex items-center gap-2 px-3.5';

  if (!isBusy && (failed !== null || facts?.goes.kind === 'nothing')) {
    return frame(
      <>
        <div className="px-3.5 py-3">
          {title(t('cannot'))}
          <div className="mt-0.5 break-keep text-body leading-body text-[color:var(--color-text-secondary)]">{failed !== null ? sentenceOf(failed.failure, card('stay.untold')).sentence : facts?.goes.kind === 'nothing' ? <Why why={facts.goes.why} /> : null}</div>
        </div>
        <div className={cn(foot, 'pb-3')}>
          {facts?.goes.kind === 'nothing' && 'named' in facts.goes.why ? <Button size="xs" variant="ghost" data-testid="work-remove-show" className="-ml-2" onClick={() => void call('task_folder_show', { task: task.id })}>{card('fileManager', { app: fileManager() })}</Button> : null}
          <span className="flex-1" />
          <Button ref={stay} size="xs" variant="ghost" onClick={onStay}>{t('close')}</Button>
          {isOpen(task) ? null : <Button size="xs" variant="outline" data-testid="work-remove-take-off" onClick={() => void workDesk.takeOff(task.id)}>{t('takeOff')}</Button>}
        </div>
      </>,
    );
  }

  const uncommitted = facts?.uncommitted ?? null;
  const ignored = facts?.goes.kind === 'folder' ? facts.goes.ignored : null;
  const heldOnly = refs.is === 'read' ? refs.facts.heldOnly : 0;
  const ofBranch = mayGo?.onlyHere ?? 0;
  const commits = keepsBranch && heldOnly > 0 ? heldOnly : ofBranch + heldOnly;
  const commitsStay = keepsBranch && heldOnly === 0;
  const heldFiles = task.tidied?.files ?? 0;
  const losses = [
    uncommitted && uncommitted.files > 0 ? <Fact key="files" icon={FileText} name={card('uncommitted', { count: uncommitted.files })} note={<Names of={uncommitted.named} />} /> : null,
    heldFiles > 0 ? <Fact key="held" icon={FileText} name={card('files', { count: heldFiles })} /> : null,
    commits > 0 ? <Fact key="commits" icon={GitCommitHorizontal} name={t('commits', { count: commits })} isQuiet={commitsStay} acts={commitsStay ? <span className="pr-1.5 text-label leading-label text-[color:var(--color-text-secondary)]">{t('stays')}</span> : null} /> : null,
    ignored && ignored.files > 0 ? <Fact key="ignored" icon={File} name={card('ignored', { count: ignored.files })} note={<Names of={ignored.named} />} /> : null,
  ].filter((loss) => loss !== null);
  const ends = !isOpen(task) ? 'nothing' : task.terminals.some(runsAgent) ? 'agent' : 'terminal';
  const said = presses === 0 || isBusy ? null : ended === 'changed' ? t('changed') : refusal?.task === task.id ? refusalWords(refusal.why) : (pressWords(press) ?? t('notEnded'));
  /** The agent may have written and committed between the question and its end. */
  const isAsTold = async () => {
    const [folder, now] = await Promise.all([isCleared ? null : call('task_folder_facts', { task: task.id }), call('task_branch_facts', { task: task.id })]);
    const same = (told: unknown, found: unknown) => JSON.stringify(told) === JSON.stringify(found);
    return refs.is === 'read' && now.kind === 'ok' && same(refs.facts, now.value) && (folder === null || (folder.kind === 'ok' && same(facts, folder.value)));
  };
  const remove = async () => {
    setIsBusy(true);
    const branchTip = mayGo !== null && !keepsBranch ? mayGo.tip : null;
    const came = await workDesk.removeTask(task.id, { branchTip, leavesBranch: branchTip === null && branch?.kind !== 'gone' }, isAsTold);
    if (came === 'gone') return;
    setEnded(came);
    setIsBusy(false);
    setPresses((before) => before + 1);
  };
  return frame(
    <>
      <div className="px-3.5 py-3">
        {title(t('title'))}
        <p className="mt-0.5 break-keep text-body leading-body text-[color:var(--color-text-secondary)]">
          {/* Said in the sentence's place, so nothing below it moves. */}
          <span className="grid">
            <span className={cn('col-start-1 row-start-1', isBusy && 'invisible')}>{t('text', { ends, what: `${isCleared ? 'held' : 'worktree'}${mayGo && !keepsBranch ? 'AndBranch' : ''}` })}</span>
            <span role="status" className="col-start-1 row-start-1">{isBusy ? t('removing') : null}</span>
          </span>
          <span className="block">{!isRead ? card('reads') : losses.length === 0 ? t('nothingLost') : null}</span>
          {branch?.kind === 'open' ? <span className="block">{t('branchOpen', { folder: folderName(branch.folder) })}</span> : null}
        </p>
        {said ? <p role="alert" data-testid="work-remove-said" className="mt-2 break-keep text-body leading-body text-[color:var(--color-text-primary)]">{said}</p> : null}
      </div>
      {isRead && losses.length > 0 ? <Band label={t('goes', { seconds: PUT_BACK_WITHIN_MS / 1000 })} isRaised>{losses}</Band> : null}
      <div className={cn(foot, losses.length > 0 && isRead ? 'border-t border-[color:var(--color-divider)] py-3' : 'pb-3')}>
        {mayGo ? <Checkbox label={t('keepBranch')} className="text-body leading-body" checked={keepsBranch} disabled={isBusy} data-testid="work-remove-keep-branch" onChange={(event) => setKeeps(event.currentTarget.checked)} /> : null}
        <span className="flex-1" />
        <Button ref={stay} size="xs" variant="ghost" disabled={isBusy} onClick={onStay}>{t('cancel')}</Button>
        <Button size="xs" variant="outline" data-confirm-step data-testid="work-remove" disabled={!isRead && !isBusy} busy={isBusy} onClick={({ detail }) => { if (detail < 2) void remove(); }}>{t('remove')}</Button>
      </div>
    </>,
  );
}
