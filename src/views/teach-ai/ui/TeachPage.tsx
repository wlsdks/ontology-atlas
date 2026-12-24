import { useState, type KeyboardEvent } from 'react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { OpenVaultCta } from '@/features/docs-vault-local';
import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { Button, PageHeaderBar, RowDisclosure, WaitStage } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { PAGE_FRAME, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';

import type { NoAnswer } from '../model/job-work';
import { useKeepRules } from '../model/use-keep-rules';
import { useTeachFolder } from '../model/use-teach-folder';
import { FirstScreen } from './FirstScreen';
import { JobsList, JobsNotRead } from './JobsList';
import { JobView } from './JobView';
import { LINES_ID, RunStatus } from './RunStatus';
import { useRunFailure } from './use-run-failure';

const PAGE = 'atlas-scroll-quiet relative flex min-h-0 flex-1 overflow-y-auto bg-[color:var(--color-canvas)]';
/** Under the last row, so it scrolls clear of a notice at the foot of the window. */
const ROOM_FOR_A_NOTICE = 'pb-24 lg:pb-24';
const MAIN = 'flex min-h-full min-w-0 flex-1 flex-col self-start text-[color:var(--color-text-primary)]';

/**
 * Teach the AI: a person says a job in a sentence, their agent tries it on made-up cases and asks what
 * was never said, one thing at a time; each answer is kept in the job's file. The same page then does
 * the job on real cases. The work on screen is the folder's, not the page's (`TeachFolder`).
 */
export function TeachPage() {
  const t = useTranslations('teachAi');
  const { handle, manifest } = useLocalVaultState('handle', 'manifest');
  const rootPath = handle ? getTauriVaultRootPath(handle) ?? null : null;
  if (rootPath !== null) return <TeachFolderPage key={rootPath} rootPath={rootPath} folderStamp={manifest} />;
  return (
    <div className={PAGE}>
      <main id="main" tabIndex={-1} data-testid="teach" data-teach-state="no-folder" className={MAIN}>
        <PageHeaderBar frame="page" title={t('title')} />
        <div className={cn(PAGE_FRAME, PAGE_STAGE_FILL)}>
          <WaitStage title={t('first.question')} className={PAGE_WAIT_LIFT} action={<OpenVaultCta testId="teach-open-vault" />} />
        </div>
      </main>
    </div>
  );
}

function TeachFolderPage({ rootPath, folderStamp }: { rootPath: string; folderStamp: unknown }) {
  const t = useTranslations('teachAi');
  const { folder, state, agent } = useTeachFolder(rootPath, folderStamp);
  const rules = useKeepRules(folder);
  const { works, open, adding, first } = state;
  const work = works?.find(({ id }) => id === open) ?? null;
  const readFailure = useRunFailure();
  const failure = work?.failed ? readFailure(work, t('run.failed', { agent: agent.name || 'AI' })) : null;
  // The run whose lines a person opened: the next one that fails starts closed.
  const [read, setRead] = useState<NoAnswer | null>(null);
  const linesOpen = Boolean(failure?.raw) && work?.noAnswer === read;
  const isFirst = works !== null && (adding || work === null);
  const shown = works === null ? state.unread ? 'failed' : 'reading' : isFirst ? 'first' : 'job';
  const scroll = useKeptScroll(`${rootPath}:teach:${isFirst ? 'first' : open}`);
  // One job needs no list, but the first screen over it needs the way back.
  // A job begun is listed before it has a name, unless it is the only one.
  const begun = works !== null && works.length > 0 && first.run ? first.text.trim() : null;
  const isListed = works !== null && (begun !== null || works.length > (isFirst ? 0 : 1));
  const leave = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !isFirst || !work || event.defaultPrevented || isImeComposing(event)) return;
    event.preventDefault();
    folder.leaveAdding();
  };

  const body = shown === 'reading' ? (
    <WaitStage mark="reading" delayed className={PAGE_WAIT_LIFT} title={t('reading')} />
  ) : shown === 'failed' ? (
    <WaitStage
      className={PAGE_WAIT_LIFT}
      title={t('readFailed')}
      data-testid="teach-failed"
      action={<Button variant="outline" className="mt-5" onClick={() => void folder.arrive()}>{t('tryAgain')}</Button>}
    />
  ) : isFirst || !work ? (
    <FirstScreen folder={folder} first={first} agent={agent} />
  ) : (
    <JobView key={work.id} folder={folder} work={work} agent={agent} isListed={isListed} rules={rules} />
  );

  return (
    <div ref={scroll} className={PAGE}>
      <main id="main" tabIndex={-1} data-testid="teach" data-teach-state={shown} onKeyDown={leave} className={MAIN}>
        <PageHeaderBar
          frame="page"
          title={t('title')}
          actions={shown === 'job' && work ? (
            <>
              <RunStatus
                key={work.id}
                work={work}
                agent={agent}
                failure={failure}
                linesOpen={linesOpen}
                onLines={() => setRead(linesOpen ? null : work.noAnswer)}
                onStop={() => folder.stop(work.id)}
                onGoOn={() => void folder.goOn(work.id)}
              />
              <Button size="sm" variant="outline" className="flex-none gap-1.5" onClick={() => folder.addJob()} data-testid="teach-add">
                <Plus size={ICON_SIZE.sm} aria-hidden />
                {t('jobs.add')}
              </Button>
            </>
          ) : null}
        />
        {shown === 'job' && failure?.raw ? (
          // Under the bar wherever the page is scrolled to, as the press that opens it is.
          <div className="sticky top-[var(--app-title-bar-height)] z-10 bg-[color:var(--color-canvas)]">
            <RowDisclosure open={linesOpen} id={LINES_ID}>
              <div className="border-b border-[color:var(--color-divider)] py-3">
                <div className="mx-auto w-full max-w-[var(--page-max)] px-5 md:px-10">
                  <pre data-testid="teach-run-lines-text" className="max-h-60 overflow-y-auto whitespace-pre-wrap font-mono text-caption leading-caption text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{failure.raw}</pre>
                </div>
              </div>
            </RowDisclosure>
          </div>
        ) : null}
        <div className={cn(PAGE_FRAME, shown === 'job' ? ROOM_FOR_A_NOTICE : PAGE_STAGE_FILL)}>
          {isListed ? (
            <div className={cn('grid min-w-0 grid-cols-[13rem_minmax(0,1fr)] gap-x-12', shown !== 'job' && 'flex-1')}>
              {/* The first screen's content starts 8px higher than a job's; the list stands still between them. */}
              <div className={cn('flex min-w-0 flex-col gap-3', shown !== 'job' && 'pt-2')}>
                <JobsList
                  works={works ?? []}
                  open={isFirst ? null : open}
                  begun={begun}
                  isBegunOpen={isFirst}
                  onOpen={(id) => void folder.open(id)}
                  onOpenBegun={() => folder.addJob()}
                />
                <JobsNotRead paths={state.notRead} />
              </div>
              {shown === 'job' ? body : <div className="flex min-w-0 flex-col">{body}</div>}
            </div>
          ) : (
            <>
              {body}
              <JobsNotRead paths={state.notRead} />
            </>
          )}
        </div>
      </main>
    </div>
  );
}
