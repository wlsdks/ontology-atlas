import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { HistoryState } from '@tanstack/react-router';

import { useLocalVaultState } from '@/entities/vault-session';
import { OpenVaultCta } from '@/features/docs-vault-local';
import type { LinkedWork } from '@/shared/contract/organization';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useTypingShortcuts } from '@/shared/lib/keyboard/use-typing-shortcut';
import type { TeachSearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import type { WorkToTeach } from '@/shared/lib/organization/work-to-teach';
import { useSwapHeight } from '@/shared/lib/render-timing/use-presence';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { Button, PageHeaderBar, useToast, WaitStage } from '@/shared/ui';
import { LastHandWriteLine } from '@/shared/ui/status/last-hand-write-line';
import { ACTIONS_AS_ICONS } from '@/shared/ui/layout/page-header-bar';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { PAGE_FRAME, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';

import { isAtRest } from '../model/job-work';
import { hasFile } from '../model/teach-folder';
import { useCopyRules } from '../model/use-copy-rules';
import { useJobActs, useJobFiles } from '../model/use-job-acts';
import { useKeepRules } from '../model/use-keep-rules';
import { useTeachFolder } from '../model/use-teach-folder';
import { FirstScreen } from './FirstScreen';
import { JobsMenu, JobTabs, listsNewJob, needsMenu, NEW_JOB, useOverflow } from './JobTabs';
import { JobView } from './JobView';
import { NotRead } from './teach-parts';

/** The panel reaches the window's edges at every width, and the bars keep its line. */
const PAGE = 'relative flex min-h-0 flex-1 overflow-hidden bg-[color:var(--color-canvas)] [--page-max:100%]';
const MAIN = 'flex min-w-0 flex-1 flex-col text-[color:var(--color-text-primary)]';

/**
 * Teach the AI: a person says a job in a sentence, their agent tries it on made-up cases and asks what
 * was never said, one thing at a time; each answer is kept in the job's file. The same page then does
 * the job on real cases. The work on screen is the folder's, not the page's (`TeachFolder`).
 */
export function TeachPage({ work, handed, entry }: { work: string | undefined; handed: HistoryState['workToTeach']; entry: string | undefined }) {
  const t = useTranslations('teachAi');
  const { handle, manifest } = useLocalVaultState('handle', 'manifest');
  const rootPath = handle ? getTauriVaultRootPath(handle) ?? null : null;
  const brought = work && entry && handed?.rootPath === rootPath ? { entry, path: work, title: handed.title, text: handed.text, leftOut: handed.leftOut } : null;
  if (rootPath !== null) return <TeachFolderPage key={rootPath} rootPath={rootPath} folderStamp={manifest} brought={brought} />;
  return (
    <div className={PAGE}>
      <main id="main" tabIndex={-1} data-testid="teach" data-teach-state="no-folder" className={MAIN}>
        <PageHeaderBar title={t('title')} />
        <div className={cn(PAGE_FRAME, PAGE_STAGE_FILL)}>
          <WaitStage title={t('first.question')} className={PAGE_WAIT_LIFT} action={<OpenVaultCta testId="teach-open-vault" />} />
        </div>
      </main>
    </div>
  );
}

function TeachFolderPage({ rootPath, folderStamp, brought }: { rootPath: string; folderStamp: unknown; brought: (WorkToTeach & { entry: string }) | null }) {
  const t = useTranslations('teachAi');
  const toast = useToast();
  const intent = useFocusIntent();
  const { folder, state, agent } = useTeachFolder(rootPath, folderStamp);
  // Before the first paint, and after the folder's jobs were asked for: the first screen stands over them.
  useLayoutEffect(() => {
    if (brought) folder.bringWork(brought.entry, brought);
  }, [brought?.entry, folder]); // eslint-disable-line react-hooks/exhaustive-deps -- one visit brings its work once
  const replaceSearch = useReplaceSearch<TeachSearch>();
  const isAboutWork = state.first.work !== null || state.first.offered !== null;
  useEffect(() => {
    const { work, offered } = folder.get().first;
    if (!work && !offered) void replaceSearch((previous) => (previous.work === undefined ? previous : { ...previous, work: undefined }));
  }, [folder, isAboutWork, replaceSearch]);
  const rules = useKeepRules(folder);
  const acts = useJobActs(folder, useJobFiles(rootPath));
  const copyRules = useCopyRules(rootPath);
  const undoLast = () => {
    if (acts.last) void acts.undo(acts.last);
  };
  // The field has the focus after a work took the place of its words, and until something is typed it has nothing of its own to take back.
  const isFillUntouched = acts.isLastFill && state.first.work !== null && state.first.text === state.first.work.text;
  // A rule kept last has its own, on the rule itself.
  useTypingShortcuts([{ combo: { key: 'z', meta: true, withoutShift: true }, onFire: undoLast, disabled: acts.last === null, inFields: isFillUntouched }]);
  const { works, open, adding, first } = state;
  const work = works?.find(({ id }) => id === open) ?? null;
  // The open job says it of its own file, beside its rules.
  const notRead = state.notRead.filter((path) => adding || path !== work?.jobPath);
  const isFirst = works !== null && (adding || work === null);
  const [listSeat, setListSeat] = useState<HTMLElement | null>(null);
  const shown = works === null ? state.unread ? 'failed' : 'reading' : isFirst ? 'first' : 'job';
  const strip = useRef<HTMLDivElement>(null);
  const isOver = useOverflow(strip, works?.length ?? 0);
  const hasJobs = works !== null && works.length > 0;
  const tab = isFirst || !work ? NEW_JOB : work.id;
  // At rest the panel ends with its content; it grows to the window's foot when work begins in the same job.
  const atRest = shown === 'job' && work !== null && isAtRest(work);
  const [stood, setStood] = useState({ tab, atRest });
  const { hostRef, capture } = useSwapHeight(stood);
  if (stood.tab !== tab || stood.atRest !== atRest) {
    setStood({ tab, atRest });
    if (stood.tab === tab) capture();
  }
  const chooseJob = async (id: string, chosen: LinkedWork) => {
    const why = await acts.link(id, chosen);
    if (why !== null) {
      toast.show(why, 'error');
      return;
    }
    folder.letWorkGo();
    void folder.open(id);
    intent.focus(() => strip.current?.querySelector<HTMLElement>('[role=tab][aria-selected=true]'), { preventScroll: true });
  };
  const isNewListed = listsNewJob(isFirst, first);
  const hasMenu = hasJobs && (needsMenu(works.length, isOver) || notRead.length > 1);
  const leave = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !isFirst || !work || event.defaultPrevented || isImeComposing(event)) return;
    event.preventDefault();
    folder.leaveAdding();
  };

  return (
    <div className={PAGE}>
      <main id="main" tabIndex={-1} data-testid="teach" data-teach-state={shown} onKeyDown={leave} className={cn(MAIN, 'min-h-0')}>
        <PageHeaderBar
          title={t('title')}
          list={shown === 'job' && !atRest ? <span ref={setListSeat} className="contents" /> : null}
          door={acts.removed === null ? undefined : (
            <LastHandWriteLine className="max-w-96" label={t('undo.removedLine')} what={acts.removed} undoLabel={t('undo.press')} closeLabel={t('undo.letGo')} onUndo={undoLast} onLetGo={acts.letGo} />
          )}
          tabs={hasJobs ? (
            <JobTabs works={works} open={tab} isAdding={isFirst} first={first} strip={strip} acts={acts} onCopy={(path) => void copyRules(path)} onOpen={(id) => void folder.open(id)} onOpenNew={() => folder.addJob()} />
          ) : undefined}
          actions={hasJobs ? (
            <>
              {hasMenu ? <JobsMenu works={works} open={tab} notRead={notRead} onOpen={(id) => void folder.open(id)} /> : <NotRead paths={notRead} className="pr-2" />}
              {isNewListed ? null : (
                <Button size="sm" variant="outline" className="flex-none" onClick={() => folder.addJob()} data-testid="teach-add">
                  <Plus size={ICON_SIZE.md} aria-hidden />
                  <span className={ACTIONS_AS_ICONS.words}>{t('jobs.add')}</span>
                </Button>
              )}
            </>
          ) : undefined}
        />
        {works === null ? (
          <div className={cn(PAGE_FRAME, PAGE_STAGE_FILL)}>
            {state.unread ? (
              <WaitStage
                className={PAGE_WAIT_LIFT}
                title={t('readFailed')}
                data-testid="teach-failed"
                action={<Button variant="outline" className="mt-5" onClick={() => void folder.arrive()}>{t('tryAgain')}</Button>}
              />
            ) : <WaitStage mark="reading" delayed className={PAGE_WAIT_LIFT} title={t('reading')} />}
          </div>
        ) : (
          <div className={cn('flex min-h-0 flex-1 flex-col px-5 pb-6 md:px-10', hasJobs ? 'pt-5' : 'pt-6')}>
            <div
              ref={hostRef}
              {...(hasJobs ? { id: `teach-tabpanel-${tab}`, role: 'tabpanel', 'aria-labelledby': `teach-tab-${tab}` } : {})}
              data-testid="teach-panel-frame"
              className={cn('relative flex-none overflow-hidden rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)]', atRest ? 'flex max-h-full flex-col' : 'h-full')}
            >
              {isFirst || !work ? <FirstScreen folder={folder} first={first} agent={agent} notRead={hasJobs ? [] : notRead} isAdding={work !== null} unlinked={works.filter((one) => hasFile(one) && one.work === null)} onChooseJob={(id, chosen) => void chooseJob(id, chosen)} onFill={acts.fillFirst} />
                : <JobView key={work.id} folder={folder} work={work} who={state.who} agent={agent} rules={rules} listSeat={listSeat} />}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
