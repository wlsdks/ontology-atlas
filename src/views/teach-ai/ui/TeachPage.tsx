import type { KeyboardEvent } from 'react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { OpenVaultCta } from '@/features/docs-vault-local';
import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { Button, PageHeaderBar, WaitStage } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { PAGE_FRAME, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';

import { useKeepRules } from '../model/use-keep-rules';
import { useTeachFolder } from '../model/use-teach-folder';
import { FirstScreen } from './FirstScreen';
import { JobsList, JobsNotRead } from './JobsList';
import { JobView } from './JobView';
import { RunStatus } from './RunStatus';

const PAGE = 'atlas-scroll-quiet relative flex min-h-0 flex-1 overflow-y-auto bg-[color:var(--color-canvas)]';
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
  const isFirst = works !== null && (adding || work === null);
  const shown = works === null ? state.unread ? 'failed' : 'reading' : isFirst ? 'first' : 'job';
  const scroll = useKeptScroll(`${rootPath}:teach:${isFirst ? 'first' : open}`);
  // One job needs no list, but the first screen over it needs the way back.
  const isListed = works !== null && works.length > (isFirst ? 0 : 1);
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
              <RunStatus key={work.id} work={work} agent={agent} onStop={() => folder.stop(work.id)} onGoOn={() => void folder.goOn(work.id)} />
              <Button size="sm" variant="outline" className="flex-none gap-1.5" onClick={() => folder.addJob()} data-testid="teach-add">
                <Plus size={ICON_SIZE.sm} aria-hidden />
                {t('jobs.add')}
              </Button>
            </>
          ) : null}
        />
        <div className={cn(PAGE_FRAME, shown === 'job' ? 'pb-16' : PAGE_STAGE_FILL)}>
          {isListed ? (
            <div className={cn('grid min-w-0 grid-cols-[13rem_minmax(0,1fr)] gap-x-12', shown !== 'job' && 'flex-1')}>
              <div className="flex min-w-0 flex-col gap-3">
                <JobsList works={works ?? []} open={open} onOpen={(id) => void folder.open(id)} />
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
