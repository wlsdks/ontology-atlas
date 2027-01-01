import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { readOpenChoice } from '@/features/projects-folder';
import type { ProjectsChange } from '@/shared/contract/projects-folder';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { stopsSecondPress } from '@/shared/lib/overlays/second-press';
import { shownName, shownPath } from '@/shared/lib/projects-folder/shown-name';
import { changeProjects, findProject } from '@/shared/lib/projects-folder/tauri-projects-folder';
import { Button } from '@/shared/ui';

import { readMoves, type ProjectNews } from '../model/project-news';

/** One line on what changed around the open projects, with what the person can do about it. The place is always there, so it is read out. */
export function NewsLine({ news }: { news: ProjectNews | null }) {
  return <div role="status">{news ? <News key={`${news.kind}:${news.projects[0]!.path}`} news={news} /> : null}</div>;
}

function News({ news }: { news: ProjectNews }) {
  const t = useTranslations('projects.news');
  const failureSentence = useFailureSentence();
  const [isBusy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const { kind, projects } = news;
  const first = projects[0]!;
  const words = { name: shownName(first.name), folder: shownPath(first.above), more: projects.length - 1, count: projects.length };
  // One folder is named only when it holds them all.
  const isHere = first.above === '' || projects.some(({ above }) => above !== first.above);

  /** Changes one after another, and tells the first that failed; what went before it stands. */
  const change = async (changes: readonly ProjectsChange[]) => {
    for (const one of changes) {
      const pressed = await changeProjects(one);
      const became = pressed.kind === 'ok' ? pressed.value[0] : undefined;
      if (became?.kind === 'done') continue;
      const why = pressed.kind === 'failed' ? pressed.failure : became?.kind === 'not-done' ? became.failure : null;
      setFailure(failureSentence(why, t('failed')).sentence);
      break;
    }
    await readOpenChoice();
  };
  const doing = (act: () => Promise<void>) => async () => {
    setBusy(true);
    setFailure(null);
    try {
      await act();
    } catch (error) {
      setFailure(failureSentence(error, t('failed')).sentence);
    } finally {
      setBusy(false);
    }
  };
  const press = (label: string, testId: string, act: () => Promise<void>, isFirst = false) => (
    <Button size="sm" variant={isFirst ? 'outline' : 'ghost'} disabled={isBusy} data-testid={testId} onClick={() => void doing(act)()}>{label}</Button>
  );
  const all = (does: 'open' | 'close') => () => change(projects.map(({ path }) => ({ kind: does, path })));

  return (
    <div ref={stopsSecondPress} data-testid="all-projects-news" data-news={kind} className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 break-keep rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] px-3.5 py-2 text-body leading-body text-[color:var(--color-text-primary)]">
      <p title={projects.length > 1 ? projects.map(({ name }) => shownName(name)).join(', ') : undefined} className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {t(kind === 'lost' || !isHere ? kind : `${kind}Here`, words)}
        {failure === null ? null : <span className="block text-[color:var(--color-status-danger)]">{failure}</span>}
      </p>
      <span className="flex flex-none items-center gap-2">
        {kind === 'moved' ? press(t('read'), 'all-projects-news-read', async () => readMoves.add(projects), true) : null}
        {kind === 'new' ? <>{press(t('openToo', words), 'all-projects-news-open', all('open'), true)}{press(t('leaveOut'), 'all-projects-news-leave', all('close'))}</> : null}
        {kind === 'lost' ? (
          <>
            {press(t('find'), 'all-projects-news-find', async () => {
              if (await findProject(first.path, t('findTitle', words))) await change([{ kind: 'found', path: first.path }]);
            }, true)}
            {press(t('takeOff'), 'all-projects-news-off', all('close'))}
          </>
        ) : null}
      </span>
    </div>
  );
}
