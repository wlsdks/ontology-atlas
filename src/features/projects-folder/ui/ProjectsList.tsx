import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import type { Project } from '@/shared/contract/projects-folder';
import { TextPress } from '@/shared/ui/controls/text-press';

import { matching, OLDER_SHOWN, type Arranged } from '../model/arrange';
import { FolderRow } from './FolderRow';
import { ProjectRow, type RowPresses } from './ProjectRow';

export function ProjectsList({ arranged, all, query, onClearQuery, presses }: {
  arranged: Arranged;
  all: readonly Project[];
  query: string;
  onClearQuery: () => void;
  presses: RowPresses;
}) {
  const t = useTranslations('projects.choose');
  const locale = useLocale();
  const [unfolded, setUnfolded] = useState({ older: false, fetched: false });
  /** The button that unfolded them is gone, so the first of them takes its focus. */
  const firstShown = useRef<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (firstShown.current === null) return;
    listRef.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(firstShown.current)}"] input`)?.focus();
    firstShown.current = null;
  }, [unfolded]);
  const unfold = (which: 'older' | 'fetched', first: Project) => {
    firstShown.current = first.path;
    setUnfolded({ ...unfolded, [which]: true });
  };
  const rows = (projects: readonly Project[]) => projects.map((project) => <ProjectRow key={project.path} project={project} presses={presses} />);

  if (query.trim() !== '') {
    const found = matching(all, query, locale);
    if (found.length > 0) return <div role="group" aria-label={query}>{rows(found)}</div>;
    return (
      <div className="flex flex-wrap items-center gap-x-4 py-4">
        <p role="status" className="break-words text-body text-[color:var(--color-text-secondary)]">{t('findNone', { query: query.trim() })}</p>
        <TextPress lead onClick={onClearQuery}>{t('findClear')}</TextPress>
      </div>
    );
  }
  if (arranged.kind === 'flat') return <div>{rows(arranged.projects)}</div>;

  const { recent, older, fetched } = arranged;
  // With nothing recent above them, the first of the older ones are what there is to see.
  const olderShown = unfolded.older || older.length <= OLDER_SHOWN ? older.length : recent.length === 0 ? OLDER_SHOWN : 0;
  const hidden = older.slice(olderShown);
  const tickedIn = (projects: readonly Project[]) => projects.filter(presses.isTicked).length;
  return (
    <div ref={listRef}>
      {recent.length > 0 ? (
        <Section title={t('recent')}>
          {recent.map((row) => row.kind === 'folder'
            ? <FolderRow key={`${row.above}/`} above={row.above} projects={row.projects} presses={presses} />
            : <ProjectRow key={row.project.path} project={row.project} presses={presses} />)}
        </Section>
      ) : null}
      {older.length > 0 ? (
        <Section title={t('older')}>
          {rows(older.slice(0, olderShown))}
          {hidden.length > 0 ? (
            <TextPress className="my-2" data-testid="show-older" onClick={() => unfold('older', hidden[0])}>
              {t(olderShown === 0 ? 'olderMore' : 'restMore', { count: hidden.length, ticked: tickedIn(hidden) })}
            </TextPress>
          ) : null}
        </Section>
      ) : null}
      {fetched.length > 0 ? (
        <Section title={t('fetched')}>
          {unfolded.fetched ? rows(fetched) : (
            <TextPress className="my-2" data-testid="show-fetched" onClick={() => unfold('fetched', fetched[0])}>
              {t('fetchedMore', { count: fetched.length, ticked: tickedIn(fetched) })}
            </TextPress>
          )}
        </Section>
      ) : null}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="mt-4 first:mt-0">
      <h3 className="text-label font-[var(--font-weight-signature)] text-[color:var(--color-text-tertiary)]">{title}</h3>
      {children}
    </section>
  );
}
